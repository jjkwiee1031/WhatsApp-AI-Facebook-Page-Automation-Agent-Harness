---
name: property-post
description: WhatsApp → Pi → social property posts for real estate agents. Transform incoming WhatsApp property notes into professional post drafts, review them, and publish approved drafts to a Facebook Page or Threads profile.
---

# Property Post Agent

This skill helps you create professional posts for real estate agents by transforming property notes (arriving via the WhatsApp pi extension) into engaging drafts. A dedicated `property-draft` subagent writes the copy; the human publishes with `/approve` to the connected Facebook Page.

## Architecture

- **WhatsApp transport**: handled by the pi extension `.pi/extensions/whatsapp-pi/` — incoming "Note to Self" messages are injected into the conversation; outgoing replies use the `whatsapp_send` tool. No daemon, CLI, or WhatsApp MCP tools exist anymore.
- **AI copywriting**: the `property-draft` subagent (`.pi/agents/property-draft.md`) writes the draft in a bounded, read-only child session. No external LLM API is called. The main agent only relays the child's text — it must not rewrite it.
- **Publishing**: the `/approve` flow (`.pi/extensions/whatsapp-pi/approve.ts`, registered as the `/approve` slash command in the same extension) reads the last draft from the session and calls `src/facebook.js` (or `src/threads.js`) directly. Triggered from the Pi TUI, or by an exact `/approve` sent to WhatsApp Note-to-Self — the whatsapp-pi extension calls `approveLastDraft(ctx)` itself, exactly like `/post`, so no LLM turn either way. A `property-post` MCP server also exists (`mcp-server/index.js`, configured in `.pi/mcp.json`) exposing the same calls for explicit agent use.

**You do not publish.** Your job stops at the draft; the human approves it.

## MCP Tools (published directly only when explicitly asked)

1. **`post_to_facebook`** — publish post text (optional image URL) to the Facebook Page
2. **`upload_photo`** — upload a photo with an optional caption
3. **`facebook_page_info`** — verify Facebook Page connection
4. **`post_to_threads`** — publish to Threads (optional public image URL); max 500 characters

## Workflow

1. A property note arrives from WhatsApp (relayed into your conversation by the extension, e.g. `/post Modern 3BR condo at KLCC, 1200 sqft, RM850k`).
2. Delegate the draft: spawn the `property-draft` subagent (`.pi/agents/property-draft.md`) with the note verbatim — that role owns the shape, the exact labels, the hashtag policy and the 800–1,200-char band. One child per note, then end your turn; its reply arrives as a new message.
3. Forward that reply over WhatsApp **verbatim** with `whatsapp_send(to: "me", ...)` — it already includes the `DRAFT` header line, the body and the closing `<<<END OF DRAFT>>>` marker. Edit nothing, and do not add an `[AI]` tag: the extension tags every outgoing message itself (`[AI] ` at send time), so what the human reads is tagged while the text `/approve` scans stays clean. The extension then replies `✅ Draft ready. Reply /approve facebook or /approve threads.` on its own. If the child could not start or returned no marker, write the draft yourself against `.pi/agents/property-draft.md` and say so. Do not publish.
4. Stop. The human approves by sending `/approve facebook` or `/approve threads` (Pi TUI or WhatsApp Note-to-Self — bare `/approve` asks which platform). The extension archives the draft to `draft/YYYY-MM-DD/`, publishes, and reports the outcome in the chat itself. Report nothing until asked.

## Setup

- `.env`: `FACEBOOK_GRAPH_URL` (required, full URL including the Graph API version), `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN` (pages_manage_posts permission). Copy `.env.example`. For Threads: `THREADS_USER_ID`, `THREADS_ACCESS_TOKEN` (threads_basic + threads_content_publish); `THREADS_GRAPH_URL` defaults to `https://graph.threads.com/v1.0`.
- Platform limits differ: Facebook allows ~2200 characters, **Threads only 500**. When the human may publish to Threads, keep the draft inside 500 characters (or state that it targets Facebook only).
- `npm install` (installs MCP SDK, axios, zod, dotenv).
- WhatsApp pairing: run `/whatsapp qr` in pi, scan with the phone.
