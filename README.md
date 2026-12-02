# Property Post Agent

> WhatsApp → Pi extension → social publishing pipeline for real estate agents.

## Summary

A lean pipeline with a mandatory human approval gate:

1. **WhatsApp transport** — a pi extension (`.pi/extensions/whatsapp-pi/`) owns the Baileys connection. Incoming "Note to Self" messages are relayed into the agent conversation (triggering a turn), and the agent replies via the `whatsapp_send` tool. There is no daemon, no CLI, no WhatsApp MCP tools.
2. **Drafting** — the agent is the copywriter. `/post <note>` from WhatsApp injects `post-template.md`, and the agent returns a **draft** (hook → details → CTA → hashtags) over WhatsApp. Nothing is published at this stage.
3. **Publishing** — `/approve` in the Pi TUI looks up the last draft in the session, asks which platform to use, and calls the matching publisher in `src/` directly (no LLM turn). Facebook and Threads are both live.

```
/post Modern 3BR condo at KLCC, 1200 sqft, fully furnished, asking RM850k
   └─► agent writes draft ─► whatsapp_send DRAFT … <<<END OF DRAFT>>>
        └─► /approve ─► pick platform ─┬─► src/facebook.js ─► Graph API ─► Page feed
                                       └─► src/threads.js ─► Threads API ─► profile
```

`/approve` only accepts a `whatsapp_send` message that starts with `DRAFT` **and** contains the
`<<<END OF DRAFT>>>` marker; the published body is what sits between the header line and the
marker. Casual WhatsApp chatter can therefore never be published by accident.

## Layout

```
.pi/extensions/whatsapp-pi/     WhatsApp extension (Baileys connection, QR pairing, message relay,
                                whatsapp_send tool, /post trigger, post-template.md)
.pi/extensions/facebook-aprove/ /approve command: draft lookup, draft archive, platform choice, publish
.pi/skills/property-post/       Agent-facing post conventions
.pi/skills/meta-guideline/      Meta Pages API reference for the agent
.pi/mcp.json                    Registers the property-post MCP server
mcp-server/index.js             MCP server: Facebook (3 tools) + Threads (1 tool)
src/facebook.js                 Graph API client (feed post, photo upload, page info)
src/threads.js                  Threads API client (container + publish, text or image)
src/config.js                   .env loading (Facebook + Threads vars)
draft/YYYY-MM-DD/*.md           Archived drafts written by /approve (gitignored)
```

## Setup

```bash
npm install
cp .env.example .env   # set FACEBOOK_PAGE_ID + FACEBOOK_ACCESS_TOKEN (THREADS_* optional, not used yet)
```

WhatsApp pairing: run `/whatsapp qr` inside pi and scan with the phone. Credentials persist in `.pi/whatsapp_auth/`.

## Flow

| Step | Where | What happens |
|---|---|---|
| 1 | WhatsApp Note-to-Self | Send `/post <property note>` |
| 2 | Pi agent | Writes the draft, sends it back with `whatsapp_send(to: "me", …)` |
| 3 | Pi TUI | `/approve` — archives the draft to `draft/`, then asks Facebook or Threads |
| 4 | `src/facebook.js` / `src/threads.js` | `POST /{PAGE_ID}/feed` on the Graph API, or Threads container + `threads_publish` |

## MCP Tools

Available to the agent as an alternative path to API publishing:

| Tool | Purpose |
|---|---|
| `post_to_facebook` | Publish post text (optional image URL) to the Page feed |
| `upload_photo` | Upload a photo with optional caption |
| `facebook_page_info` | Verify Page connection |
| `post_to_threads` | Publish post text (optional public image URL) to Threads |

## Technology

| Category | Technology |
|---|---|
| Language | JavaScript (Node.js ≥ 18, ES modules) |
| WhatsApp transport | pi extension + `@whiskeysockets/baileys` |
| Agent | pi coding agent (LLM does the copywriting) |
| Publishing | Meta Graph API via `src/facebook.js` (MCP wrapper: `mcp-server/index.js`) |
| Threads publishing | Threads API via `src/threads.js` (container → `threads_publish`, 500-char limit) |
| Storage | Filesystem only (`.pi/whatsapp_auth/` for session creds, `draft/` for archived drafts) |
