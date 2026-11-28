---
name: property-post
description: WhatsApp → Pi → Facebook property posts for real estate agents. Transform incoming WhatsApp property notes into professional Facebook posts and publish them to property agent pages.
---

# Property Post Agent

This skill helps you create professional Facebook posts for real estate agents by transforming property notes (arriving via the WhatsApp pi extension) into engaging Facebook posts and publishing them to the connected Facebook Page.

## Architecture

- **WhatsApp transport**: handled by the pi extension `.pi/extensions/whatsapp-pi/` — incoming "Note to Self" messages are injected into the conversation; outgoing replies use the `whatsapp_send` tool. No daemon, CLI, or WhatsApp MCP tools exist anymore.
- **AI copywriting**: you (the pi agent) write the post directly in-conversation. No external LLM API is called.
- **Facebook publishing**: via the `property-post` MCP server (`mcp-server/index.js`, configured in `.pi/mcp.json`).

## MCP Tools

1. **`post_to_facebook`** — publish post text (optional image URL) to the Facebook Page
2. **`upload_photo`** — upload a photo with an optional caption
3. **`facebook_page_info`** — verify Facebook Page connection

## Workflow

1. A property note arrives from WhatsApp (relayed into your conversation by the extension, e.g. `/post Modern 3BR condo at KLCC, 1200 sqft, RM850k`).
2. Write a structured Facebook post: hook → property details → call to action → hashtags. Respect the ~2200-char limit and Facebook formatting conventions.
3. Call `post_to_facebook` with the post body.
4. Report the result; the user relays the outcome back over WhatsApp via `whatsapp_send`.

## Setup

- `.env`: `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN` (pages_manage_posts permission), optional `FACEBOOK_GRAPH_URL` (default v21.0). Copy `.env.example`.
- `npm install` (installs MCP SDK, axios, zod, dotenv).
- WhatsApp pairing: run `/whatsapp qr` in pi, scan with the phone.
