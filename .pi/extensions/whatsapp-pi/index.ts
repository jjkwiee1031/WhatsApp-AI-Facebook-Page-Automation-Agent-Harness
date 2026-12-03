/**
 * WhatsApp Extension for Pi Agent
 *
 * Connects WhatsApp to Pi using Baileys: QR pairing, footer status indicators,
 * Note-to-Self message relay, and a self-only whatsapp_send tool.
 *
 * Modules:
 * - client.ts         Baileys connection + self-only send/receive + pure helpers
 * - components.ts     QR pairing TUI component
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { WhatsAppClient, NOT_CONNECTED_ERROR, type IncomingSelfMessage, type WhatsAppConnectionStatus } from "./client.ts";
import { WhatsAppStatusComponent } from "./components.ts";
import { approveLastDraft, parseApprovePlatform, DRAFT_END_MARKER, WHATSAPP_SEND_TOOL } from "./approve.ts";

// ── libsignal TUI noise suppression ─────────────────────────────────────────

const NOISY_PATTERNS = ["Opening session:", "Closing session:", "pendingPreKey", "Session already"];

function installLibsignalNoiseFilter(): void {
	const wrap = (origWrite: typeof process.stdout.write) => {
		return function (this: unknown, chunk: unknown, ...args: unknown[]): boolean {
			const str = typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? chunk.toString() : "";
			if (NOISY_PATTERNS.some((pattern) => str.includes(pattern))) {
				return true;
			}
			return (origWrite as (chunk: unknown, ...args: unknown[]) => boolean).apply(this, [chunk, ...args]);
		};
	};
	process.stdout.write = wrap(process.stdout.write.bind(process.stdout));
	process.stderr.write = wrap(process.stderr.write.bind(process.stderr));
}

installLibsignalNoiseFilter();

// One definition: the runtime list is the type (adding a mode here adds it everywhere).
const RELAY_MODES = ["notify", "auto", "off"] as const;
type WhatsAppRelayMode = (typeof RELAY_MODES)[number];
const DEFAULT_RELAY_MODE: WhatsAppRelayMode = "notify";

function isRelayMode(value: string): value is WhatsAppRelayMode {
	return (RELAY_MODES as readonly string[]).includes(value);
}

const POST_TRIGGER_PREFIX = "/post ";
// Every agent-originated WhatsApp message carries this tag so the Note-to-Self chat shows at a
// glance what the agent sent and what was typed on the phone. Applied at send time only: the
// `whatsapp_send` argument (and therefore the DRAFT body `/approve` publishes) stays untagged.
const AGENT_PREFIX = "[AI] ";

function markAgent(text: string): string {
	return text.startsWith(AGENT_PREFIX) ? text : `${AGENT_PREFIX}${text}`;
}
const POST_TEMPLATE_PATH = path.join(import.meta.dirname, "post-template.md");
// `/approve` or `/approve <platform>` (facebook|fb|threads|th). Without an argument the
// chat is asked which platform to use; the TUI form opens the dialog instead.
const APPROVE_TRIGGER = /^\/approve(?:\s+(\S+))?\s*$/i;

const STATUS_BAR_LABEL: Record<WhatsAppConnectionStatus, { text: string; color: "success" | "warning" } | null> = {
	connected: null, // label built dynamically from user name/JID
	connecting: { text: "[WA: connecting]", color: "warning" },
	qr_ready: { text: "[WA: scan QR]", color: "warning" },
	disconnected: null,
};

// ── Pure helpers: trigger classification, chat copy, status label ──────────
// Everything the extension says in the chat is built here, so the /post, /approve and relay
// paths keep one wording and the handlers below stay wiring. No pi context, no client.

const PREVIEW_MAX = 60;
const MEDIA_PLACEHOLDER = "[Media/Attachment]";
const DRAFT_READY_NOTICE = "✅ Draft ready. Reply /approve facebook or /approve threads.";

function preview(text: string, fallback = ""): string {
	if (!text) return fallback;
	return text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX - 3)}...` : text;
}

type IncomingTrigger = { kind: "approve"; arg: string } | { kind: "post"; note: string } | { kind: "relay" };

/** `/approve [platform]` publishes, `/post <note>` drafts; everything else is an ordinary note. */
function classifyTrigger(text: string): IncomingTrigger {
	const approve = APPROVE_TRIGGER.exec(text.trim());
	if (approve) return { kind: "approve", arg: approve[1] ?? "" };
	if (text.startsWith(POST_TRIGGER_PREFIX)) return { kind: "post", note: text.slice(POST_TRIGGER_PREFIX.length).trim() };
	return { kind: "relay" };
}

type StatusView = { status: WhatsAppConnectionStatus; userName: string | null; userJid: string | null };

/** Status-bar label for a connection status, or null when there is nothing to show. */
function statusBarLabel(status: StatusView): { text: string; color: "success" | "warning" } | null {
	if (status.status === "connected") {
		return { text: `[WA: ${status.userName || status.userJid?.split("@")[0] || "connected"}]`, color: "success" };
	}
	return STATUS_BAR_LABEL[status.status];
}

function qrPairingNotice(): string {
	return (
		"### WhatsApp QR Code Pairing\n" +
		"A pairing QR code was generated for your WhatsApp account.\n\n" +
		"👉 **Type `/whatsapp qr`** to open the pairing screen and scan the QR code with WhatsApp on your phone (**Settings > Linked Devices > Link a Device**)."
	);
}

function connectedNotice(account: { jid: string; name?: string }, relayMode: WhatsAppRelayMode): string {
	return (
		`✅ **WhatsApp Connected Successfully!**\n` +
		`- **Account:** ${account.name || "WhatsApp User"}\n` +
		`- **JID:** \`${account.jid}\`\n` +
		`- **Relay Mode:** \`${relayMode}\`\n\n` +
		`The agent can now send WhatsApp messages using the \`whatsapp_send\` tool.`
	);
}

function generatingDraftNotice(note: string): string {
	return (
		`⏳ Generating draft for: ${preview(note)}\n` +
		`I'll send the draft here — then reply /approve facebook or /approve threads.`
	);
}

function incomingNotice(msg: Pick<IncomingSelfMessage, "text" | "chatJid" | "isGroup">): string {
	return (
		`📨 **WhatsApp Note to Self (${msg.isGroup ? "Group Chat" : "Self Chat"}):**\n` +
		`- **Chat:** \`${msg.chatJid}\`\n\n` +
		`> ${msg.text}\n\n` +
		`*To respond back, call \`whatsapp_send(message: "...")\`.*`
	);
}

function statusNotice(status: StatusView, relayMode: WhatsAppRelayMode): string {
	return (
		`**WhatsApp Status:**\n` +
		`- **Connection:** ${status.status}\n` +
		`- **User:** ${status.userName || "N/A"} (${status.userJid || "N/A"})\n` +
		`- **Relay Mode:** \`${relayMode}\`\n` +
		`- **Commands:** \`/whatsapp connect\`, \`/whatsapp qr\`, \`/whatsapp send\`, \`/whatsapp disconnect\`, \`/whatsapp clear\``
	);
}

// ── LLM Tool Schema ────────────────────────────────────────────────────────

const WhatsAppSendParamsSchema = Type.Object({
	message: Type.String({
		description: "Text message content to send",
	}),
	mediaPath: Type.Optional(
		Type.String({
			description: "Optional local file path to an image, video, audio, or document to send as an attachment",
		}),
	),
	caption: Type.Optional(
		Type.String({
			description: "Optional caption for the media attachment",
		}),
	),
});
type WhatsAppSendParams = Static<typeof WhatsAppSendParamsSchema>;

// ── Main Entry Point ───────────────────────────────────────────────────────

export default function whatsappExtension(pi: ExtensionAPI): void {
	const client = new WhatsAppClient(path.join(process.cwd(), ".pi", "whatsapp_auth"));

	let currentContext: ExtensionContext | null = null;
	let relayMode: WhatsAppRelayMode = DEFAULT_RELAY_MODE;
	let lastQrShown: string | null = null;

	// ── UI helpers (fail-safe when context is stale/dead) ──

	function getSafeContext(): ExtensionContext | null {
		if (!currentContext) return null;
		try {
			void currentContext.cwd;
			return currentContext;
		} catch {
			currentContext = null;
			return null;
		}
	}

	function safeNotify(message: string, type: "info" | "warning" | "error" = "info"): void {
		const ctx = getSafeContext();
		if (!ctx) return;
		try {
			ctx.ui.notify(message, type);
		} catch {
			currentContext = null;
		}
	}

	function safeFollowUp(message: Parameters<typeof pi.sendMessage>[0], options?: Parameters<typeof pi.sendMessage>[1]): void {
		try {
			pi.sendMessage(message, { ...options, deliverAs: "followUp" });
		} catch {}
	}

	/** The extension's one outgoing text path: tag it, then write into the Note-to-Self chat. */
	function sendToSelf(text: string) {
		return client.sendTextMessage(markAgent(text));
	}

	/** Send a message back over WhatsApp (Note-to-Self only), or fall back to a TUI notify. */
	function waSay(text: string): void {
		if (!client.isConnected()) {
			safeNotify(text, "warning");
			return;
		}
		void sendToSelf(text)
			.then((r) => {
				if (!r.success) safeNotify(`WhatsApp reply failed: ${r.error}`, "warning");
			})
			.catch((err: any) => safeNotify(`WhatsApp reply failed: ${err?.message ?? err}`, "warning"));
	}

	function updateStatus(ctx?: ExtensionContext): void {
		const targetCtx = ctx ?? getSafeContext();
		if (!targetCtx) return;

		try {
			const label = statusBarLabel(client.getStatus());
			targetCtx.ui.setStatus("whatsapp", label ? targetCtx.ui.theme.fg(label.color, label.text) : undefined);
		} catch {
			currentContext = null;
		}
	}

	// ── Client event wiring ──

	client.on("statusChange", () => updateStatus());

	client.on("error", (err: Error) => safeNotify(`WhatsApp error: ${err.message}`, "error"));

	client.on("qr", (qr) => {
		if (qr === lastQrShown) return;
		lastQrShown = qr;
		updateStatus();
		safeFollowUp({ customType: "whatsapp-qr", content: qrPairingNotice(), display: true });
	});

	client.on("connected", ({ jid, name }) => {
		lastQrShown = null;
		updateStatus();
		safeFollowUp({
			customType: "whatsapp-status",
			content: connectedNotice({ jid, name }, relayMode),
			display: true,
		});
	});

	client.on("disconnected", ({ isLoggedOut }) => {
		updateStatus();
		safeNotify(
			isLoggedOut ? "WhatsApp logged out. Please reconnect to pair again." : "WhatsApp disconnected.",
			isLoggedOut ? "warning" : "info",
		);
	});

	client.on("message", (msg: IncomingSelfMessage) => {
		// /approve trigger: calls the publish flow directly, like /post. Dispatching the
		// slash command here (pi.sendUserMessage with expandPromptTemplates) never reached
		// the handler, so the trigger is a plain function call on the live context.
		// `/approve facebook` / `/approve threads` skip the platform question (`say` echoes
		// the publish steps back into this chat).
		const trigger = classifyTrigger(msg.text ?? "");

		if (trigger.kind === "approve") {
			const { arg } = trigger;
			const platform = parseApprovePlatform(arg);
			if (platform === null) {
				waSay(`Unknown platform "${arg}".\n/approve facebook\n/approve threads`);
				return;
			}
			const ctx = getSafeContext();
			if (!ctx) {
				safeNotify("WA /approve: no active session context — run /whatsapp connect first", "error");
				return;
			}
			void approveLastDraft(ctx, { platform, say: waSay }).catch((err: any) =>
				waSay(`/approve failed: ${err?.message ?? err}`),
			);
			return;
		}

		// /post trigger: fires an agent turn regardless of relay mode, bypassing raw relay.
		if (trigger.kind === "post") {
			const note = trigger.note;
			if (!note) return;
			let template: string;
			try {
				template = fs.readFileSync(POST_TEMPLATE_PATH, "utf8");
			} catch {
				safeNotify("post-template.md missing — cannot process /post", "error");
				return;
			}
			waSay(generatingDraftNotice(note));
			safeFollowUp(
				{
					customType: "whatsapp-property-post",
					content: template.replace("{NOTE}", note),
					display: true,
				},
				{ triggerTurn: true },
			);
			return;
		}

		if (relayMode === "notify" || relayMode === "auto") {
			safeNotify(`WA (Note to Self): ${preview(msg.text, MEDIA_PLACEHOLDER)}`, "info");
		}
		if (relayMode === "auto" && msg.text) {
			safeFollowUp(
				{ customType: "whatsapp-incoming", content: incomingNotice(msg), display: true },
				{ triggerTurn: true },
			);
		}
	});

	// ── LLM Tool ──

	pi.registerTool({
		name: WHATSAPP_SEND_TOOL,
		label: "WhatsApp Send",
		description:
			"Send a WhatsApp message (text or media attachment) to your own Note-to-Self chat. There is no target argument: messaging another chat or contact is impossible. The extension tags what goes out with '[AI]' itself — never add that tag to `message`.",
		parameters: WhatsAppSendParamsSchema,
		executionMode: "sequential",

		async execute(_toolCallId, params: WhatsAppSendParams) {
			const textResult = (label: string, r: Awaited<ReturnType<typeof client.sendTextMessage>>) =>
				r.success
					? { content: [{ type: "text", text: `Successfully sent ${label} to your Note-to-Self chat. Message ID: ${r.id}` }] }
					: { content: [{ type: "text", text: `Failed to send ${label}: ${r.error}` }] };

			if (!client.isConnected()) {
				return { content: [{ type: "text", text: `Error: ${NOT_CONNECTED_ERROR}` }] };
			}

			if (params.mediaPath) {
				const r = await client.sendMediaMessage(params.mediaPath, markAgent(params.caption || params.message));
				return textResult("media message", r);
			}

			const r = await sendToSelf(params.message);
			// The draft just went out: close the /post loop with the approval syntax.
			if (r.success && params.message.includes(DRAFT_END_MARKER)) {
				waSay(DRAFT_READY_NOTICE);
			}
			return textResult("WhatsApp message", r);
		},
	});

	// ── CLI Flags ──

	pi.registerFlag("whatsapp", {
		description: "Connect to WhatsApp automatically on agent startup",
		type: "boolean",
		default: false,
	});

	pi.registerFlag("whatsapp-relay", {
		description: `Incoming WhatsApp self-message relay behavior: ${RELAY_MODES.join(", ")}`,
		type: "string",
		default: DEFAULT_RELAY_MODE,
	});

	// ── /approve slash command ──
	// Same flow as the WhatsApp `/approve` trigger above (TUI entry point).

	pi.registerCommand("approve", {
		description: "Publish the last property post draft (usage: /approve [facebook|threads])",
		handler: async (args, ctx) => {
			const platform = parseApprovePlatform(args);
			if (platform === null) {
				ctx.ui.notify(`Unknown platform "${args.trim()}" — use facebook or threads.`, "error");
				return;
			}
			await approveLastDraft(ctx, { platform });
		},
	});

	// ── /whatsapp slash command ──

	pi.registerCommand("whatsapp", {
		description: "Manage WhatsApp connection and pairing (usage: /whatsapp [connect|status|qr|send|disconnect|clear|mode])",
		handler: async (args, ctx) => {
			currentContext = ctx;
			const parts = (args?.trim() ?? "").split(/\s+/);
			const subcommand = parts[0]?.toLowerCase() || "";

			switch (subcommand) {
				case "connect": {
					if (client.isConnected()) {
						ctx.ui.notify("WhatsApp is already connected.", "info");
						return;
					}
					ctx.ui.notify("Connecting to WhatsApp via Baileys...", "info");
					await client.connect();
					updateStatus(ctx);
					break;
				}

				case "disconnect": {
					await client.disconnect();
					updateStatus(ctx);
					ctx.ui.notify("WhatsApp disconnected.", "info");
					break;
				}

				case "clear":
				case "logout": {
					const confirmed = await ctx.ui.confirm(
						"Confirm Clear WhatsApp Session",
						"Are you sure you want to clear the WhatsApp session? This will disconnect and delete all saved login credentials from disk.",
					);
					if (confirmed) {
						await client.clearSession();
						updateStatus(ctx);
						ctx.ui.notify("WhatsApp session and credentials cleared.", "info");
					}
					break;
				}

				case "qr": {
					if (client.isConnected()) {
						ctx.ui.notify("Already connected to WhatsApp!", "info");
						return;
					}
					if (client.getStatus().status === "disconnected") {
						ctx.ui.notify("Connecting to generate QR code...", "info");
						await client.connect();
					}
					// Wait for the code instead of opening the modal right away: Baileys generates it on a
					// callback after connect() resolves and the modal caches its first render, so opening
					// early showed "Connecting..." with no QR at all — the path a fresh pairing takes.
					const ascii = client.getStatus().currentQrAscii ?? (await client.waitForQr());
					if (!ascii) {
						ctx.ui.notify("QR code not ready yet. Please wait a moment...", "warning");
						return;
					}

					if (ctx.mode === "tui") {
						await ctx.ui.custom<void>((_tui, theme, _kb, done) => new WhatsAppStatusComponent(client, theme, () => done()));
					} else {
						safeFollowUp({ customType: "whatsapp-qr", content: `### WhatsApp QR Code:\n\`\`\`\n${ascii}\n\`\`\``, display: true });
					}
					break;
				}

				case "send": {
					// Manual send from the terminal, typed by the human: deliberately not tagged `[AI]`,
					// so an untagged message in the chat means "a human sent this".
					const messageText = parts.slice(1).join(" ");
					if (!messageText) {
						ctx.ui.notify("Usage: /whatsapp send <message_text>", "warning");
						return;
					}
					const res = await client.sendTextMessage(messageText);
					ctx.ui.notify(res.success ? "Message sent to your Note-to-Self chat." : `Failed: ${res.error}`, res.success ? "info" : "error");
					break;
				}

				case "mode": {
					const modeArg = parts[1]?.toLowerCase();
					if (modeArg && isRelayMode(modeArg)) {
						relayMode = modeArg;
						ctx.ui.notify(`WhatsApp relay mode set to: ${relayMode}`, "info");
					} else {
						ctx.ui.notify("Usage: /whatsapp mode [notify|auto|off]", "warning");
					}
					break;
				}

				case "status":
				default: {
					const status = client.getStatus();
					safeFollowUp({
						customType: "whatsapp-status",
						content: statusNotice(status, relayMode),
						display: true,
					});
					break;
				}
			}
		},
	});

	// ── Session lifecycle ──

	pi.on("session_start", async (_event, ctx) => {
		currentContext = ctx;

		const relayFlag = pi.getFlag("whatsapp-relay");
		if (typeof relayFlag === "string" && isRelayMode(relayFlag)) {
			relayMode = relayFlag;
		}

		if (pi.getFlag("whatsapp") === true) {
			client.connect().catch((err) => safeNotify(`WhatsApp auto-connect failed: ${err.message}`, "error"));
		}

		updateStatus(ctx);
	});

	pi.on("turn_start", async (_event, ctx) => {
		currentContext = ctx;
		updateStatus(ctx);
	});

	pi.on("session_before_switch", async () => (currentContext = null));
	pi.on("session_before_fork", async () => (currentContext = null));
	pi.on("session_before_compact", async () => (currentContext = null));
	pi.on("session_shutdown", async () => {
		currentContext = null;
		await client.disconnect();
	});
}
