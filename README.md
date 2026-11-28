# Property Post Agent

> WhatsApp → Pi extension → Facebook Page publishing pipeline for real estate agents.

## Summary

A lean two-layer pipeline:

1. **WhatsApp transport** — a pi extension (`.pi/extensions/whatsapp-pi/`) owns the Baileys connection. Incoming "Note to Self" messages are relayed directly into the agent conversation (triggering a turn), and the agent replies via the `whatsapp_send` tool. There is no daemon, no CLI, no WhatsApp MCP tools.
2. **Facebook publishing** — a slim MCP server (`mcp-server/index.js`) exposes `post_to_facebook`, `upload_photo`, and `facebook_page_info` over the Meta Graph API v21.0.

The agent itself is the copywriter: when a property note like

```
/post Modern 3BR condo at KLCC, 1200 sqft, fully furnished, asking RM850k
```

arrives from WhatsApp, it writes the structured post (hook → details → CTA → hashtags) in-conversation and publishes it with `post_to_facebook`.

## Layout

```
.pi/extensions/whatsapp-pi/   WhatsApp extension (Baileys connection, QR pairing, message relay, whatsapp_send tool)
.pi/skills/property-post/     Skill instructions for the agent
.pi/mcp.json                  Registers the property-post MCP server
mcp-server/index.js           Facebook-only MCP server (3 tools)
src/facebook.js               Graph API client (feed post, photo upload, page info)
src/config.js                 .env loading (Facebook vars only)
```

## Setup

```bash
npm install
cp .env.example .env   # set FACEBOOK_PAGE_ID + FACEBOOK_ACCESS_TOKEN
```

WhatsApp pairing: run `/whatsapp qr` inside pi and scan with the phone. Credentials persist in `.pi/whatsapp_auth/`.

## Facebook MCP Tools

| Tool | Purpose |
|---|---|
| `post_to_facebook` | Publish post text (optional image URL) to the Page feed |
| `upload_photo` | Upload a photo with optional caption |
| `facebook_page_info` | Verify Page connection |

## Technology

| Category | Technology |
|---|---|
| Language | JavaScript (Node.js ≥ 18, ES modules) |
| WhatsApp transport | pi extension + `@whiskeysockets/baileys` |
| Agent | pi coding agent (LLM does the copywriting) |
| Publishing | Meta Graph API v21.0 via `mcp-server/index.js` |
| Storage | Filesystem only (`.pi/whatsapp_auth/`) |
