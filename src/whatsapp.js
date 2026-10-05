import { EventEmitter } from "node:events";
import path from "node:path";
import fs from "node:fs";
import { mkdir } from "node:fs/promises";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import pino from "pino";

/**
 * Baileys service layer. This file deliberately contains no MCP registration.
 *
 * Events:
 *   status       { status, qr?, user?, reason? }
 *   qr           { qr }               // raw QR string; render it in your CLI/UI
 *   ready        { user }
 *   message      { jid, participant, id, fromMe, pushName, text, timestamp, raw }
 *   messages     { messages, type }   // raw Baileys messages.upsert payload
 *   error        Error
 *
 * Status values: disconnected, connecting, qr_required, connected, logged_out
 */
function resolveAuthDir(specifiedDir) {
  if (specifiedDir) return path.resolve(specifiedDir);
  const sessionName = process.env.WHATSAPP_SESSION?.trim();
  if (sessionName) {
    const sessionDir = path.resolve(`whatsapp-sessions/${sessionName}`);
    if (fs.existsSync(path.join(sessionDir, "creds.json"))) {
      return sessionDir;
    }
  }
  const defaultDir = path.resolve("whatsapp-sessions/default");
  if (fs.existsSync(path.join(defaultDir, "creds.json"))) {
    return defaultDir;
  }
  return sessionName
    ? path.resolve(`whatsapp-sessions/${sessionName}`)
    : defaultDir;
}

export class WhatsAppService extends EventEmitter {
  constructor({
    authDir,
    logger = pino({ level: process.env.BAILEYS_LOG_LEVEL ?? "silent" }),
    browserName = "Claw MCP",
    reconnect = true,
    reconnectMinMs = 1_500,
    reconnectMaxMs = 30_000,
    messageCacheLimit = 500,
  } = {}) {
    super();
    this.authDir = resolveAuthDir(authDir);
    this.logger = logger;
    this.browserName = browserName;
    this.reconnectEnabled = reconnect;
    this.reconnectMinMs = reconnectMinMs;
    this.reconnectMaxMs = reconnectMaxMs;
    this.messageCacheLimit = messageCacheLimit;

    this.status = "disconnected";
    this.qr = null;
    this.user = null;
    this.lastDisconnect = null;

    this.socket = null;
    this.authState = null;
    this.saveCreds = null;
    this.connectPromise = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.manualStop = false;

    // In-memory cache only. It is not a full WhatsApp history store.
    this.messagesByJid = new Map();
  }

  hasSession() {
    const credsPath = path.join(this.authDir, "creds.json");
    try {
      const stats = fs.statSync(credsPath);
      return stats.size > 10;
    } catch {
      return false;
    }
  }

  getStatus() {
    return {
      status: this.status,
      hasQr: Boolean(this.qr),
      user: this.user,
      lastDisconnect: this.lastDisconnect,
      reconnectAttempts: this.reconnectAttempts,
      authDir: this.authDir,
      hasSavedSession: this.hasSession(),
    };
  }

  getQRCode() {
    return this.qr;
  }

  getRecentMessages(jid = null, limit = 50) {
    const safeLimit = Math.max(0, Math.min(Number(limit) || 50, this.messageCacheLimit));
    if (jid && jid !== "all") {
      return (this.messagesByJid.get(jid) ?? []).slice(-safeLimit);
    }
    const all = [];
    for (const msgs of this.messagesByJid.values()) {
      all.push(...msgs);
    }
    all.sort((a, b) => a.timestamp - b.timestamp);
    return all.slice(-safeLimit);
  }

  async connect(timeoutMs = 15000) {
    this.manualStop = false;

    if (this.status === "connected") return this.getStatus();
    if (this.connectPromise) return this.connectPromise;

    this.clearReconnectTimer();

    let resolveHandshake;
    let timer = null;
    const handshakePromise = new Promise((resolve) => {
      resolveHandshake = resolve;
    });

    const onReady = () => {
      cleanup();
      resolveHandshake(this.getStatus());
    };
    const onQr = () => {
      cleanup();
      resolveHandshake(this.getStatus());
    };
    const onError = (err) => {
      cleanup();
      resolveHandshake({ ...this.getStatus(), error: err?.message || String(err) });
    };

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      this.off("ready", onReady);
      this.off("qr", onQr);
      this.off("error", onError);
    };

    this.once("ready", onReady);
    this.once("qr", onQr);
    this.once("error", onError);

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup();
        resolveHandshake(this.getStatus());
      }, timeoutMs);
      timer.unref?.();
    }

    this.connectPromise = (async () => {
      try {
        await this.startSocket();
        return await handshakePromise;
      } finally {
        cleanup();
        this.connectPromise = null;
      }
    })();

    try {
      return await this.connectPromise;
    } catch (error) {
      if (!this.manualStop && this.reconnectEnabled) this.scheduleReconnect();
      throw error;
    }
  }

  async startSocket() {
    this.status = "connecting";
    this.qr = null;
    this.emitStatus();

    await mkdir(this.authDir, { recursive: true });

    // Load saved credentials. They survive process restarts; messages/status do not.
    if (!this.authState) {
      const auth = await useMultiFileAuthState(this.authDir);
      this.authState = auth.state;
      this.saveCreds = auth.saveCreds;
    }

    const socket = makeWASocket({
      auth: this.authState,
      browser: Browsers.ubuntu(this.browserName),
      logger: this.logger,
      // QR is exposed through connection.update; no browser/terminal side effect.
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });

    this.socket = socket;

    socket.ev.on("creds.update", this.saveCreds);

    socket.ev.on("connection.update", (update) => {
      // Ignore events from sockets replaced by a later reconnect attempt.
      if (this.socket !== socket) return;
      void this.handleConnectionUpdate(socket, update);
    });

    socket.ev.on("messages.upsert", (payload) => {
      if (this.socket !== socket) return;
      this.handleMessages(payload);
    });

    return this.getStatus();
  }

  async handleConnectionUpdate(socket, update) {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      this.qr = qr;
      this.status = "qr_required";
      this.emit("qr", { qr });
      this.emitStatus();
    }

    if (connection === "connecting") {
      this.status = this.qr ? "qr_required" : "connecting";
      this.emitStatus();
      return;
    }

    if (connection === "open") {
      this.qr = null;
      this.status = "connected";
      this.user = socket.user ?? null;
      this.lastDisconnect = null;
      this.reconnectAttempts = 0;
      this.emitStatus();
      this.emit("ready", { user: this.user });
      return;
    }

    if (connection === "close") {
      const error = lastDisconnect?.error;
      const statusCode = error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;

      this.lastDisconnect = {
        statusCode: statusCode ?? null,
        message: error?.message ?? "Connection closed",
        at: new Date().toISOString(),
      };
      this.socket = null;
      this.user = null;
      this.qr = null;
      this.status = loggedOut ? "logged_out" : "disconnected";
      this.emitStatus({ reason: this.lastDisconnect });

      if (error) {
        if (statusCode === DisconnectReason.connectionReplaced) {
          console.error(
            "⚠️ [WhatsApp] Connection replaced by another process/terminal session. WhatsApp allows only one active connection per session."
          );
        }
        // EventEmitter throws when "error" has no listeners, so log as a fallback.
        if (this.listenerCount("error") > 0) this.emit("error", error);
        else this.logger?.error?.({ err: error }, "WhatsApp connection closed");
      }

      if (!this.manualStop && this.reconnectEnabled && !loggedOut) {
        this.scheduleReconnect();
      }
    }
  }

  handleMessages(payload) {
    this.emit("messages", payload);

    for (const raw of payload.messages ?? []) {
      const jid = raw.key?.remoteJid;
      if (!jid || !raw.message) continue;

      const normalized = {
        jid,
        participant: raw.key?.participant ?? null,
        id: raw.key?.id ?? null,
        fromMe: Boolean(raw.key?.fromMe),
        pushName: raw.pushName ?? null,
        text: extractMessageText(raw.message),
        timestamp: raw.messageTimestamp
          ? Number(raw.messageTimestamp) * 1000
          : Date.now(),
        raw,
      };

      const items = this.messagesByJid.get(jid) ?? [];
      items.push(normalized);
      if (items.length > this.messageCacheLimit) {
        items.splice(0, items.length - this.messageCacheLimit);
      }
      this.messagesByJid.set(jid, items);

      this.emit("message", normalized);
    }
  }

  async sendMessage(jid, text) {
    if (this.status !== "connected" || !this.socket) {
      throw new Error(`WhatsApp is not connected (status: ${this.status})`);
    }
    if (typeof jid !== "string" || !jid.trim()) {
      throw new TypeError("jid must be a non-empty WhatsApp JID");
    }
    if (typeof text !== "string" || !text.trim()) {
      throw new TypeError("text must be a non-empty string");
    }

    const result = await this.socket.sendMessage(jid.trim(), { text });
    return {
      success: true,
      jid: result?.key?.remoteJid ?? jid.trim(),
      id: result?.key?.id ?? null,
      fromMe: Boolean(result?.key?.fromMe),
    };
  }

  scheduleReconnect() {
    if (this.reconnectTimer || this.manualStop || !this.reconnectEnabled) return;

    const delay = Math.min(
      this.reconnectMinMs * 2 ** this.reconnectAttempts,
      this.reconnectMaxMs,
    );
    this.reconnectAttempts += 1;

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.manualStop || this.status === "connected") return;

      try {
        await this.connect();
      } catch (error) {
        this.emit("error", error);
        this.scheduleReconnect();
      }
    }, delay);

    this.reconnectTimer.unref?.();
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  emitStatus(extra = {}) {
    this.emit("status", { ...this.getStatus(), ...extra });
  }

  /**
   * Stop this service without deleting saved authentication.
   * Call this for app shutdown; a later connect() can reuse the session.
   */
  async disconnect() {
    this.manualStop = true;
    this.clearReconnectTimer();

    const socket = this.socket;
    this.socket = null;
    this.qr = null;
    this.user = null;
    this.status = "disconnected";

    if (socket) {
      try {
        // Closing the WebSocket avoids a logout and preserves the linked session.
        socket.ws?.close();
      } catch (error) {
        this.logger?.debug?.({ error }, "Error while closing WhatsApp WebSocket");
      }
    }

    this.emitStatus();
  }

  /**
   * Log out the linked device and remove credentials. A new QR scan is required.
   */
  async logout() {
    this.manualStop = true;
    this.clearReconnectTimer();

    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        await socket.logout();
      } catch (error) {
        this.logger?.warn?.({ error }, "Baileys logout returned an error");
      }
    }

    this.authState = null;
    this.saveCreds = null;
    this.qr = null;
    this.user = null;
    this.status = "logged_out";
    this.emitStatus();

    // Remove only this session's auth files; callers should choose authDir carefully.
    const { rm } = await import("node:fs/promises");
    await rm(this.authDir, { recursive: true, force: true });
  }
}

function extractMessageText(message) {
  if (!message) return "";

  // Unwrap common message wrappers.
  const content =
    message.ephemeralMessage?.message ??
    message.viewOnceMessage?.message ??
    message.viewOnceMessageV2?.message ??
    message.documentWithCaptionMessage?.message ??
    message;

  return (
    content.conversation ??
    content.extendedTextMessage?.text ??
    content.imageMessage?.caption ??
    content.videoMessage?.caption ??
    content.documentMessage?.caption ??
    content.buttonsResponseMessage?.selectedDisplayText ??
    content.listResponseMessage?.title ??
    content.templateButtonReplyMessage?.selectedDisplayText ??
    ""
  );
}

// Convenient singleton for simple applications. For multiple WhatsApp accounts,
// create separate WhatsAppService instances with different authDir values.
export const whatsapp = new WhatsAppService();
export default whatsapp;
