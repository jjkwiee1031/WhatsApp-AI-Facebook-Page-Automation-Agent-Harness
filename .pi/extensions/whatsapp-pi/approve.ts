/**
 * The `/approve` publish flow, in one place.
 *
 * Two callers, both in whatsapp-pi: the `/approve [platform]` slash command (TUI) and the
 * WhatsApp Note-to-Self `/approve [platform]` trigger, which calls `approveLastDraft()`
 * directly instead of dispatching a slash command (`pi.sendUserMessage("/approve",
 * { expandPromptTemplates: true })` silently did nothing, so the trigger is wired like
 * `/post`: event → function call). The trigger passes `say` so the same steps are echoed
 * to the WhatsApp chat.
 *
 * Draft lookup: scan the session branch backwards for the last whatsapp_send tool
 * call whose message starts with "DRAFT" AND contains the explicit end marker.
 * Body = text between the DRAFT header line and the marker; anything after the
 * marker (e.g. ambiguity notes) is excluded. Casual WhatsApp chatter never contains
 * the marker, so it can't be mistaken for a draft.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { postToFacebook } from "../../../src/facebook.js";
import { postToThreads, MAX_TEXT_CHARS } from "../../../src/threads.js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DRAFT_END_MARKER = "<<<END OF DRAFT>>>";

/** The tool whose call carries a draft; the scanner below looks it up by this name. */
export const WHATSAPP_SEND_TOOL = "whatsapp_send";

export type ApprovePlatform = "facebook" | "threads";

const PLATFORM_ALIASES: Record<string, ApprovePlatform> = {
	facebook: "facebook",
	fb: "facebook",
	page: "facebook",
	threads: "threads",
	th: "threads",
	thread: "threads",
};

const PLATFORM_LABEL: Record<ApprovePlatform, string> = { facebook: "Facebook", threads: "Threads" };

const PLATFORM_OPTIONS_MESSAGE = "Which platform?\n/approve facebook\n/approve threads";

/**
 * `""`/undefined → no platform given (ask); null → unrecognised argument.
 */
export function parseApprovePlatform(arg: string | undefined): ApprovePlatform | null | undefined {
	const key = (arg ?? "").trim().toLowerCase();
	if (!key) return undefined;
	return PLATFORM_ALIASES[key] ?? null;
}

// Repo root anchored to this file, so drafts land in the project regardless of cwd.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

// Only these two members are needed, which lets the command context and the plain
// session context (whatsapp-pi's message trigger) share the flow.
type ApproveContext = Pick<ExtensionContext, "ui" | "sessionManager">;

interface ToolCallBlock {
	type: "toolCall";
	name: string;
	arguments: Record<string, unknown>;
}

export function extractLastDraft(entries: any[]): string | null {
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry.type !== "message") continue;
		const msg = entry.message;
		if (msg?.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (let j = msg.content.length - 1; j >= 0; j--) {
			const block = msg.content[j] as ToolCallBlock;
			if (block?.type !== "toolCall" || block.name !== WHATSAPP_SEND_TOOL) continue;
			const text = typeof block.arguments?.message === "string" ? block.arguments.message : "";
			if (!text.startsWith("DRAFT") || !text.includes(DRAFT_END_MARKER)) continue;
			// Body: between the DRAFT header line and the end marker.
			const firstNewline = text.indexOf("\n");
			const afterHeader = firstNewline === -1 ? "" : text.slice(firstNewline + 1);
			const body = afterHeader.slice(0, afterHeader.indexOf(DRAFT_END_MARKER)).trim();
			return body || null;
		}
	}
	return null;
}

function pad(n: number): string {
	return String(n).padStart(2, "0");
}

// Local time on purpose: toISOString() would file late-evening drafts under tomorrow.
function dateStamp(d: Date): string {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeStamp(d: Date): string {
	return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function saveDraftToMarkdown(body: string): Promise<string> {
	const now = new Date();
	const stamp = dateStamp(now);
	const dir = join(REPO_ROOT, "draft", stamp);
	const file = join(dir, `draft-${stamp}-${timeStamp(now)}.md`);
	await mkdir(dir, { recursive: true });
	await writeFile(file, body.endsWith("\n") ? body : `${body}\n`, "utf8");
	return file;
}

/**
 * Which platform to publish to, and its post body. `platform` skips the dialog (the
 * WhatsApp `/approve <platform>` form); otherwise the caller's `say` gets the options
 * (WhatsApp) or the TUI dialog opens. Returns null when nothing was picked.
 */
async function selectPlatform(
	ctx: ApproveContext,
	body: string,
	platform: ApprovePlatform | undefined,
	say: ((text: string) => void) | undefined,
): Promise<{ platform: ApprovePlatform; label: string; result: { success: boolean; postId?: string; error?: unknown } } | null> {
	let picked = platform;

	if (!picked) {
		if (say) {
			say(PLATFORM_OPTIONS_MESSAGE);
			return null;
		}
		const choice = await ctx.ui.select("Choose a platform:", ["Facebook", "Threads"]);
		if (choice === "Facebook") picked = "facebook";
		else if (choice === "Threads") picked = "threads";
		else return null;
	}

	const result =
		picked === "facebook" ? await postToFacebook(body) : await postToThreads(body);
	return { platform: picked, label: PLATFORM_LABEL[picked], result };
}

interface ApproveOptions {
	/** Publish straight to this platform instead of asking. */
	platform?: ApprovePlatform;
	/** Mirror user-facing steps to WhatsApp (the trigger passes its own sender). */
	say?: (text: string) => void;
}

/**
 * Archive the last draft, pick a platform, publish. Returns true when something was
 * published. Never throws for expected outcomes (no draft, no platform picked,
 * publisher failure) — each is reported through `ctx.ui.notify` and, when given, `say`.
 */
export async function approveLastDraft(ctx: ApproveContext, options: ApproveOptions = {}): Promise<boolean> {
	const { platform, say } = options;
	const report = (text: string, type: "info" | "warning" | "error" = "info") => {
		// One surface per outcome: with `say` the chat gets it (waSay falls back to `ui.notify` while
		// the client is offline), otherwise the TUI does.
		if (say) say(text);
		else ctx.ui.notify(text, type);
	};

	let draft: string | null = null;
	try {
		draft = extractLastDraft(ctx.sessionManager.getBranch() as any);
	} catch (err: any) {
		ctx.ui.notify(`Failed to read session history: ${err?.message ?? err}`, "error");
		return false;
	}

	if (!draft) {
		report(
			`No publishable draft found (needs a whatsapp_send message starting with "DRAFT" and containing "${DRAFT_END_MARKER}"). Generate one with /post in WhatsApp.`,
			"warning",
		);
		return false;
	}

	try {
		const saved = await saveDraftToMarkdown(draft);
		ctx.ui.notify(`Draft saved: ${saved}`, "info");
	} catch (err: any) {
		ctx.ui.notify(`Draft save failed (continuing to publish): ${err?.message ?? err}`, "error");
	}

	// postToThreads rejects longer input (MAX_TEXT_CHARS); catching it here spares a pointless API call.
	if (platform === "threads" && draft.length > MAX_TEXT_CHARS) {
		report(
			`Draft is ${draft.length} characters — Threads caps at ${MAX_TEXT_CHARS}. Send /approve facebook, or shorten the draft.`,
			"error",
		);
		return false;
	}

	const picked = await selectPlatform(ctx, draft, platform, say);
	if (!picked) {
		// With `say`, selectPlatform already replied with the platform options.
		if (!say) report("No platform selected — nothing published.", "warning");
		return false;
	}

	report(`Publishing draft to ${picked.label}...`, "info");
	const result = picked.result;
	if (result.success) {
		report(`✅ Published to ${picked.label}. Post ID: ${result.postId}`, "info");
		return true;
	}
	report(`❌ ${picked.label} publish failed: ${result.error}`, "error");
	return false;
}