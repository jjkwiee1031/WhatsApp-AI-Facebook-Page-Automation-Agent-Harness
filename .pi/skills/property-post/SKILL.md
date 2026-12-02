---
name: property-post
description: WhatsApp → Pi → social property posts for real estate agents. Transform incoming WhatsApp property notes into professional post drafts, review them, and publish approved drafts to a Facebook Page or Threads profile.
---

# Property Post Agent

This skill helps you create professional posts for real estate agents by transforming property notes (arriving via the WhatsApp pi extension) into engaging drafts, which the human publishes with `/approve` to the connected Facebook Page.

## Architecture

- **WhatsApp transport**: handled by the pi extension `.pi/extensions/whatsapp-pi/` — incoming "Note to Self" messages are injected into the conversation; outgoing replies use the `whatsapp_send` tool. No daemon, CLI, or WhatsApp MCP tools exist anymore.
- **AI copywriting**: you (the pi agent) write the post directly in-conversation. No external LLM API is called.
- **Publishing**: the `/approve` extension command (`.pi/extensions/facebook-aprove/`) reads the last draft from the session and calls `src/facebook.js` (or `src/threads.js`) directly. A `property-post` MCP server also exists (`mcp-server/index.js`, configured in `.pi/mcp.json`) exposing the same calls for explicit agent use.

**You do not publish.** Your job stops at the draft; the human approves it.

## MCP Tools (published directly only when explicitly asked)

1. **`post_to_facebook`** — publish post text (optional image URL) to the Facebook Page
2. **`upload_photo`** — upload a photo with an optional caption
3. **`facebook_page_info`** — verify Facebook Page connection
4. **`post_to_threads`** — publish to Threads (optional public image URL); max 500 characters

## Workflow

1. A property note arrives from WhatsApp (relayed into your conversation by the extension, e.g. `/post Modern 3BR condo at KLCC, 1200 sqft, RM850k`).
2. Write a structured post draft: hook → property details → call to action → hashtags. Respect the ~2200-char limit and Facebook formatting conventions.
3. Send the draft back over WhatsApp with `whatsapp_send(to: "me", …)`, using the `DRAFT` header line and the closing `<<<END OF DRAFT>>>` marker. Do not publish.
4. Stop. The human runs `/approve` in the Pi TUI, picks the platform, and the draft is archived to `draft/YYYY-MM-DD/` and published. Report nothing until asked.

## Setup

- `.env`: `FACEBOOK_GRAPH_URL` (required, full URL including the Graph API version), `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN` (pages_manage_posts permission). Copy `.env.example`. For Threads: `THREADS_USER_ID`, `THREADS_ACCESS_TOKEN` (threads_basic + threads_content_publish); `THREADS_GRAPH_URL` defaults to `https://graph.threads.com/v1.0`.
- Platform limits differ: Facebook allows ~2200 characters, **Threads only 500**. When the human may publish to Threads, keep the draft inside 500 characters (or state that it targets Facebook only).
- `npm install` (installs MCP SDK, axios, zod, dotenv).
- WhatsApp pairing: run `/whatsapp qr` in pi, scan with the phone.
