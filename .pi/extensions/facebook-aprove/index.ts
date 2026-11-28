/**
 * Property Approve Extension for Pi Agent
 *
 * `/approve` publishes the most recent property post draft (sent via whatsapp_send with a
 * "DRAFT" prefix) directly to the Facebook Page — no LLM turn involved.
 *
 * Draft lookup: scans the session branch backwards for the last whatsapp_send tool call
 * whose message starts with "DRAFT" AND contains the explicit end marker
 * (DRAFT_END_MARKER). Body = text between the DRAFT header line and the marker; anything
 * after the marker (e.g. ambiguity notes) is excluded. Casual WhatsApp chatter never
 * contains the marker, so it can't be mistaken for a draft.
 */

export const DRAFT_END_MARKER = "<<<END OF DRAFT>>>";

import { postToFacebook } from "../../../src/facebook.js";

interface ToolCallBlock {
	type: "toolCall";
	name: string;
	arguments: Record<string, unknown>;
}

function extractLastDraft(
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

export default function propertyApproveExtension(pi: {
	registerCommand: (name: string, def: { description: string; handler: (args: string, ctx: any) => Promise<void> }) => void;
}): void {
	pi.registerCommand("approve", {
		description: "Publish the last property post draft to the Facebook Page (usage: /approve)",
		handler: async (_args, ctx) => {
			let draft: string | null = null;
			try {
				draft = extractLastDraft(ctx.sessionManager.getBranch() as any);
			} catch (err: any) {
				ctx.ui.notify(`Failed to read session history: ${err?.message ?? err}`, "error");
				return;
			}

			if (!draft) {
				ctx.ui.notify(
				`No publishable draft found (needs a whatsapp_send message starting with "DRAFT" and containing "${DRAFT_END_MARKER}"). Generate one with /post in WhatsApp.`,
				"warning",
			);
				return;
			}

			ctx.ui.notify("Publishing draft to Facebook Page...", "info");
			const result = await postToFacebook(draft);
			if (result.success) {
				ctx.ui.notify(`✅ Published to Facebook. Post ID: ${result.postId}`, "info");
			} else {
				ctx.ui.notify(`❌ Facebook publish failed: ${result.error}`, "error");
			}
		},
	});
}
