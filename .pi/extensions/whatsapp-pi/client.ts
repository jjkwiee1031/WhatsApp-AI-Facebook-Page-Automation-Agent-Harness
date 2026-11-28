/**
 * WhatsAppClient — Baileys connection and socket manager.
 *
 * Self-only policy:
 * - Incoming: only "Note to Self" messages (fromMe AND chat == my own JID) are relayed.
 * - Outgoing: sending is hard-restricted to my own Note-to-Self chat ("me").
 *
 * Also contains pure JID/text/media helpers (formerly message-utils.ts).
 */

import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import makeWASocket, {
	DisconnectReason,
	fetchLatestBaileysVersion,
	generateMessageIDV2,
	makeCacheableSignalKeyStore,
	useMultiFileAuthState,
	type proto,
	type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import type { WhatsAppClientView } from "./components.ts";

// ── Pure helpers: JIDs, message text, media content ────────────────────────

/** Normalize a phone number or raw target into a WhatsApp JID ("me" kept as sentinel). */
function formatJid(target: string): string {
	const trimmed = target.trim().toLowerCase() === "myself" ? "me" : target.trim();
	if (trimmed.toLowerCase() === "me") return "me";
	if (trimmed.includes("@")) {
		return trimmed.endsWith("@c.us") ? trimmed.replace("@c.us", "@s.whatsapp.net") : trimmed;
	}
	const digits = trimmed.replace(/\D/g, "");
	return digits ? `${digits}@s.whatsapp.net` : trimmed;
}

/** Strip device suffix and non-digits: "<number>:<device>@s.whatsapp.net" -> "<number>". */
function jidToNumber(jid: string): string {
	return jid.split("@")[0].split(":")[0].replace(/\D/g, "");
}

/** True if jid refers to my own chat (phone JID or LID form, ignoring device suffix). */
function isSelfChat(jid: string, userJid: string | null, userLid: string | null = null): boolean {
	const target = jidToNumber(jid);
	if (!target) return false;
	if (jid.endsWith("@s.whatsapp.net")) {
		const selfNumber = userJid ? jidToNumber(userJid) : null;
		return !!selfNumber && selfNumber === target;
	}
	if (jid.endsWith("@lid")) {
		const selfLid = userLid ? jidToNumber(userLid) : null;
		return !!selfLid && selfLid === target;
	}
	return false;
}

/** My own bare JID (device suffix stripped), or null if unknown. */
function selfJid(userJid: string | null): string | null {
	return userJid ? `${jidToNumber(userJid)}@s.whatsapp.net` : null;
}

/** Resolve "me"/"myself" to my own JID; pass-through otherwise (null when unknown). */
function resolveSelfJid(jid: string, userJid: string | null): string | null {
	const formatted = formatJid(jid);
	return formatted === "me" ? selfJid(userJid) : formatted;
}

/** Extract displayable text from a Baileys message (captions fall back to document name). */
function extractMessageText(msg: proto.IMessage): string {
	return (
		msg.conversation ??
		msg.extendedTextMessage?.text ??
		msg.imageMessage?.caption ??
		msg.videoMessage?.caption ??
		msg.documentMessage?.caption ??
		(msg.documentMessage?.fileName ? `[Document: ${msg.documentMessage.fileName}]` : "") ??
		""
	);
}

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const VIDEO_EXTS = [".mp4", ".mov", ".mkv", ".avi"];
const AUDIO_MIMES: Record<string, string> = { ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/ogg", ".m4a": "audio/mp4" };

/** Build a Baileys message content object for a local media file. */
function buildMediaContent(resolvedPath: string, caption?: string): Record<string, unknown> {
	const buffer = fs.readFileSync(resolvedPath);
	const ext = path.extname(resolvedPath).toLowerCase();
	const fileName = path.basename(resolvedPath);
	const captionOpt = caption || undefined;

	if (IMAGE_EXTS.includes(ext)) return { image: buffer, caption: captionOpt };
	if (VIDEO_EXTS.includes(ext)) return { video: buffer, caption: captionOpt };
	if (AUDIO_MIMES[ext]) return { audio: buffer, mimetype: AUDIO_MIMES[ext] };
	return { document: buffer, mimetype: "application/octet-stream", fileName, caption: captionOpt };
}

export interface SendResult {
	success: boolean;
	id?: string;
	error?: string;
	toJid?: string;
}

export type WhatsAppConnectionStatus = "disconnected" | "connecting" | "qr_ready" | "connected";

export interface IncomingSelfMessage {
	id: string;
	chatJid: string;
	text: string;
	isGroup: boolean;
	timestamp: number;
}

const RECONNECT_DELAY_MS = 5000;
const MESSAGE_STORE_LIMIT = 200;
const NOT_CONNECTED_ERROR = "WhatsApp is not connected. Run '/whatsapp connect' in the terminal first.";
const SELF_ONLY_ERROR = "Sending is restricted to your own Note-to-Self chat only. Use 'me' as the recipient.";

export class WhatsAppClient extends EventEmitter implements WhatsAppClientView {
	private sock: WASocket | null = null;
	private readonly authDir: string;
	private status: WhatsAppConnectionStatus = "disconnected";
	private userJid: string | null = null;
	private userLid: string | null = null;
	private userName: string | null = null;
	private currentQr: string | null = null;
	private currentQrAscii: string | null = null;
	private reconnectTimeout: NodeJS.Timeout | null = null;
	private intentionalDisconnect = false;
	private readonly sentMessageIds = new Set<string>();
	private readonly messageStore = new Map<string, proto.IMessage>();

	constructor(authDir: string) {
		super();
		this.authDir = authDir;
		if (!fs.existsSync(this.authDir)) {
			fs.mkdirSync(this.authDir, { recursive: true });
		}
	}

	// ── Inspection ──────────────────────────────────────────────────────────

	getStatus() {
		return {
			status: this.status,
			userJid: this.userJid,
			userName: this.userName,
			authDir: this.authDir,
			currentQrAscii: this.currentQrAscii,
		};
	}

	isConnected(): boolean {
		return this.status === "connected" && this.sock !== null;
	}

	getQrCode() {
		return { raw: this.currentQr, ascii: this.currentQrAscii };
	}

	// ── Connection lifecycle ────────────────────────────────────────────────

	async connect(): Promise<void> {
		if (this.status === "connected" || this.status === "connecting") return;

		this.intentionalDisconnect = false;
		this.setStatus("connecting");

		try {
			const logger = pino({ level: "silent" });
			const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
			const { version } = await fetchLatestBaileysVersion();

			this.sock = makeWASocket({
				version,
				logger,
				auth: {
					creds: state.creds,
					keys: makeCacheableSignalKeyStore(state.keys, logger),
				},
				printQRInTerminal: false,
				generateHighQualityLinkPreview: true,
				syncFullHistory: false,
				getMessage: async (key) => (key.id ? this.messageStore.get(key.id) : undefined),
			});

			this.sock.ev.on("creds.update", saveCreds);
			this.sock.ev.on("connection.update", (update) => this.onConnectionUpdate(update));
			this.sock.ev.on("messages.upsert", ({ messages }) => {
				for (const raw of messages) this.handleIncomingMessage(raw);
			});
		} catch (err) {
			this.setStatus("disconnected");
			this.emit("error", err instanceof Error ? err : new Error(String(err)));
			if (!this.intentionalDisconnect) this.scheduleReconnect();
		}
	}

	async disconnect(): Promise<void> {
		this.intentionalDisconnect = true;
		if (this.reconnectTimeout) {
			clearTimeout(this.reconnectTimeout);
			this.reconnectTimeout = null;
		}
		if (this.sock) {
			try {
				this.sock.end(undefined);
			} catch {}
			this.sock = null;
		}
		this.setStatus("disconnected");
	}

	async clearSession(): Promise<void> {
		await this.disconnect();
		this.cleanAuthDir();
	}

	private onConnectionUpdate(update: Partial<{ connection: string; lastDisconnect: any; qr: string }>): void {
		const { connection, lastDisconnect, qr } = update;

		if (qr) {
			this.currentQr = qr;
			qrcode.generate(qr, { small: true }, (ascii) => {
				this.currentQrAscii = ascii;
				this.setStatus("qr_ready");
				this.emit("qr", qr, ascii);
			});
		}

		if (connection === "open") {
			this.currentQr = null;
			this.currentQrAscii = null;
			this.userJid = this.sock?.user?.id ?? null;
			this.userLid = this.sock?.user?.lid ?? null;
			this.userName = this.sock?.user?.name ?? null;
			this.setStatus("connected");
			this.emit("connected", { jid: this.userJid ?? "", name: this.userName ?? undefined });
		} else if (connection === "close") {
			const statusCode = lastDisconnect?.error?.output?.statusCode as number | undefined;
			const isLoggedOut = statusCode === DisconnectReason.loggedOut;

			this.userJid = null;
			this.userLid = null;
			this.userName = null;
			this.setStatus("disconnected");
			this.emit("disconnected", { statusCode, isLoggedOut });

			if (isLoggedOut) this.cleanAuthDir();
			else if (!this.intentionalDisconnect) this.scheduleReconnect();
		}
	}

	private setStatus(status: WhatsAppConnectionStatus): void {
		this.status = status;
		this.emit("statusChange", status);
	}

	private scheduleReconnect(): void {
		if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
		this.reconnectTimeout = setTimeout(() => {
			if (!this.intentionalDisconnect && this.status !== "connected") {
				this.connect().catch(() => {});
			}
		}, RECONNECT_DELAY_MS);
	}

	// ── Incoming messages ───────────────────────────────────────────────────

	private handleIncomingMessage(raw: proto.IWebMessageInfo): void {
		if (!raw.message || !raw.key) return;

		const id = raw.key.id ?? "";
		this.rememberMessage(id, raw.message);

		// Strictly self-only: messages sent by me in my own Note-to-Self chat.
		// (fromMe alone also matches messages I sent to other contacts/groups.)
		if (!raw.key.fromMe) return;
		if (this.sentMessageIds.has(id)) return; // avoid echo loops

		const chatJid = raw.key.remoteJid ?? "";
		const chatJidAlt = (raw.key as any).remoteJidAlt as string | undefined;
		if (chatJid.endsWith("@broadcast") || chatJid === "status@broadcast") return;
		if (!isSelfChat(chatJid, this.userJid, this.userLid) && !(chatJidAlt && isSelfChat(chatJidAlt, this.userJid, this.userLid))) return;

		this.emit("message", {
			id,
			chatJid,
			text: extractMessageText(raw.message).trim(),
			isGroup: chatJid.endsWith("@g.us"),
			timestamp: raw.messageTimestamp ? Number(raw.messageTimestamp) * 1000 : Date.now(),
		} satisfies IncomingSelfMessage);
	}

	private rememberMessage(id: string, message: proto.IMessage): void {
		if (!id) return;
		this.messageStore.set(id, message);
		if (this.messageStore.size > MESSAGE_STORE_LIMIT) {
			const oldest = this.messageStore.keys().next().value;
			if (oldest) this.messageStore.delete(oldest);
		}
	}

	// ── Outgoing messages (self-only) ───────────────────────────────────────

	async sendTextMessage(to: string, text: string): Promise<SendResult> {
		if (!this.isConnected() || !this.sock) return { success: false, error: NOT_CONNECTED_ERROR };

		try {
			const jid = resolveSelfJid(to, this.userJid);
			if (!jid || !isSelfChat(jid, this.userJid)) return { success: false, error: SELF_ONLY_ERROR };

			const result = await this.sock.sendMessage(jid, { text }, { messageId: this.nextMessageId() });
			this.rememberMessage(result?.key?.id ?? "", result?.message ?? undefined);
			return { success: true, id: result?.key?.id, toJid: jid };
		} catch (err: any) {
			return { success: false, error: err?.message || String(err) };
		}
	}

	async sendMediaMessage(to: string, filePath: string, caption?: string): Promise<SendResult> {
		if (!this.isConnected() || !this.sock) return { success: false, error: NOT_CONNECTED_ERROR };

		const resolvedPath = path.resolve(filePath);
		if (!fs.existsSync(resolvedPath)) {
			return { success: false, error: `File not found at path: ${resolvedPath}` };
		}

		try {
			const jid = resolveSelfJid(to, this.userJid);
			if (!jid || !isSelfChat(jid, this.userJid)) return { success: false, error: SELF_ONLY_ERROR };

			const content = buildMediaContent(resolvedPath, caption);
			const result = await this.sock.sendMessage(jid, content as any, { messageId: this.nextMessageId() });
			this.rememberMessage(result?.key?.id ?? "", result?.message ?? undefined);
			return { success: true, id: result?.key?.id, toJid: jid };
		} catch (err: any) {
			return { success: false, error: err?.message || String(err) };
		}
	}

	private nextMessageId(): string {
		const messageId = generateMessageIDV2(this.sock?.user?.id);
		this.sentMessageIds.add(messageId);
		return messageId;
	}

	// ── Session storage ─────────────────────────────────────────────────────

	private cleanAuthDir(): void {
		if (!fs.existsSync(this.authDir)) return;
		try {
			fs.rmSync(this.authDir, { recursive: true, force: true });
			fs.mkdirSync(this.authDir, { recursive: true });
		} catch {}
	}
}
