/**
 * The `/approve` publish flow, in one place.
 *
 * Two callers, both in whatsapp-pi: the `/approve` slash command (TUI) and the WhatsApp
 * Note-to-Self `/approve` trigger, which calls `approveLastDraft()` directly instead of
 * dispatching a slash command (`pi.sendUserMessage("/approve", { expandPromptTemplates: true })`
 * silently did nothing, so the trigger is wired like `/post`: event → function call).
 *
 * Draft lookup: scan the session branch backwards for the last whatsapp_send tool
 * call whose message starts with "DRAFT" AND contains the explicit end marker.
 * Body = text between the DRAFT header line and the marker; anything after the
 * marker (e.g. ambiguity notes) is excluded. Casual WhatsApp chatter never contains
 * the marker, so it can't be mistaken for a draft.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { postToFacebook } from "../../../src/facebook.js";
import { postToThreads } from "../../../src/threads.js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DRAFT_END_MARKER = "<<<END OF DRAFT>>>";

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
			if (block?.type !== "toolCall" || block.name !== "whatsapp_send") continue;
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
 * Ask which platform to publish to, then run the matching publisher from src/.
 * Returns null when the dialog is cancelled or reports an unknown platform.
 */
async function selectPlatform(
	ctx: ApproveContext,
	body: string,
): Promise<{ platform: string; result: { success: boolean; postId?: string; error?: unknown } } | null> {
	const choice = await ctx.ui.select("Choose a platform:", ["Facebook", "Threads"]);

	switch (choice) {
		case "Facebook":
			return { platform: "Facebook", result: await postToFacebook(body) };
		case "Threads":
			return { platform: "Threads", result: await postToThreads(body) };
		default:
			return null;
	}
}

/**
 * Archive the last draft, ask for a platform, publish. Returns true when
 * something was published. Never throws for expected outcomes (no draft, cancelled
 * dialog, publisher failure) — every case is reported through `ctx.ui.notify`.
 */
export async function approveLastDraft(ctx: ApproveContext): Promise<boolean> {
	let draft: string | null = null;
	try {
		draft = extractLastDraft(ctx.sessionManager.getBranch() as any);
	} catch (err: any) {
		ctx.ui.notify(`Failed to read session history: ${err?.message ?? err}`, "error");
		return false;
	}

	if (!draft) {
		ctx.ui.notify(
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

	const picked = await selectPlatform(ctx, draft);
	if (!picked) {
		ctx.ui.notify("No platform selected — nothing published.", "warning");
		return false;
	}

	ctx.ui.notify(`Publishing draft to ${picked.platform}...`, "info");
	const result = picked.result;
	if (result.success) {
		ctx.ui.notify(`✅ Published to ${picked.platform}. Post ID: ${result.postId}`, "info");
		return true;
	}
	ctx.ui.notify(`❌ ${picked.platform} publish failed: ${result.error}`, "error");
	return false;
}