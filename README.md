# Property Post Agent

> WhatsApp → Pi extension → social publishing pipeline for real estate agents.

## Walkthrough (screenshots)

<!-- Placeholders: drop your images in `screenshot/` with the filenames below, then replace each
     "(placeholder)" line with its commented-out markdown image tag. -->

End-to-end run, four frames:

| # | Frame | Shows | File |
|---|---|---|---|
| 1 | WhatsApp — incoming | `/post <property note>` note sent to Note-to-Self, then `⏳ Generating draft for: …` | `screenshot/01-whatsapp-note.png` |
| 2 | WhatsApp — draft | `[AI] DRAFT …` message ending in `<<<END OF DRAFT>>>`, plus `/approve facebook` reply | `screenshot/02-whatsapp-draft-approve.png` |
| 3 | Facebook Page | The published property post on the Page feed | `screenshot/03-facebook-post.png` |
| 4 | Threads | The same draft published to the Threads profile | `screenshot/04-threads-post.png` |

### 1. WhatsApp — the note and the draft request

<!-- ![WhatsApp note-to-self: /post command and 'Generating draft' reply](screenshot/01-whatsapp-note.png) -->

> _[screenshot placeholder: WhatsApp Note-to-Self — `/post` note in, `⏳ Generating draft for: …` out]_

### 2. WhatsApp — the draft and the approval

<!-- ![WhatsApp note-to-self: DRAFT message with END OF DRAFT marker, then /approve facebook](screenshot/02-whatsapp-draft-approve.png) -->

> _[screenshot placeholder: WhatsApp Note-to-Self — `[AI] DRAFT …` + `<<<END OF DRAFT>>>` and `/approve facebook`]_

### 3. Facebook — published post

<!-- ![The property post live on the Facebook Page feed](screenshot/03-facebook-post.png) -->

> _[screenshot placeholder: the published post on the Facebook Page feed]_

### 4. Threads — published post

<!-- ![The same property post live on the Threads profile](screenshot/04-threads-post.png) -->

> _[screenshot placeholder: the published post on the Threads profile]_

## Summary

A lean pipeline with a mandatory human approval gate:

1. **WhatsApp transport** — a pi extension (`.pi/extensions/whatsapp-pi/`) owns the Baileys connection. Incoming "Note to Self" messages are relayed into the agent conversation (triggering a turn), and the agent replies via the `whatsapp_send` tool. There is no daemon, no CLI, no WhatsApp MCP tools.
2. **Drafting** — the agent is the orchestrator, not the copywriter. `/post <note>` from WhatsApp spawns the `property-draft` subagent (`.pi/agents/property-draft.md`), which owns the post conventions and returns the complete WhatsApp message (header line, body, `<<<END OF DRAFT>>>`). The main agent forwards it verbatim. Nothing is published at this stage.
3. **Publishing** — `/approve` looks up the last draft, echoes each step back to WhatsApp, and calls the matching publisher in `src/` directly (no LLM turn). Facebook and Threads are both live. Send `/approve` to your Note-to-Self, optionally as `/approve facebook` or `/approve threads` to skip the platform question; run it in the Pi TUI to pick from a dialog instead.

```
/post Modern 3BR condo at KLCC, 1200 sqft, fully furnished, asking RM850k
   └─► "⏳ Generating draft for: …" back to WhatsApp
        └─► main agent ─► spawn property-draft subagent ─► draft text back
             └─► parent forwards verbatim ─► whatsapp_send DRAFT ... <<<END OF DRAFT>>>
                  └─► "✅ Draft ready. Reply /approve facebook or /approve threads."
                       └─► /approve facebook ─┬─► src/facebook.js ─► Graph API ─► Page feed
                                              └─► src/threads.js ─► Threads API ─► profile
```

Every step of the publish is reported back into the chat: `Publishing draft to Facebook...`, then
`✅ Published to Facebook. Post ID: …` or `❌ … publish failed: <reason> (code …)`. `/approve` with
no argument replies with the two platform options; `/approve threads` refuses a draft longer than 500
characters before calling the API.

`/approve` only accepts a `whatsapp_send` message that starts with `DRAFT` **and** contains the
`<<<END OF DRAFT>>>` marker; the published body is what sits between the header line and the
marker. Casual WhatsApp chatter can therefore never be published by accident.

## Telling agent messages apart

The Note-to-Self chat carries both your phone's notes and the agent's replies, and Baileys shows
both as sent by you. Every message the extension sends therefore goes out tagged `[AI] ` — including
the draft. The tag is added at send time, after the session record is written, so the `whatsapp_send`
argument (and the body `/approve` publishes) stays untagged.

## Delegation convention

**Prefer a subagent for any bounded, self-contained job.** The main agent's context is the shared
resource, so it orchestrates rather than does: drafting copy is the `property-draft` role's job,
not something to write inline. Keep this true for new work in this project — publish, review and
generate through a named role rather than expanding the main conversation.

- Roles live in `.pi/agents/<name>.md`; the filename stem is the launch name
  (`agent: "property-draft"`). List them with `subagents_list`, or `/subagent list`.
- A role's **frontmatter** is the enforced part: `tools` becomes Pi's `--tools` allowlist,
  `spawning: false` denies the child every spawning tool, `session-mode`/`auto-exit`/`thinking`/`model`
  set the child's launch. A child inherits the parent's model only when `model` is omitted.
- A role's **body** becomes the child's appended system prompt (`system-prompt: append`). The main
  agent never reads it — only the harness does. Keep the body in the child's voice ("you write…"),
  not as instructions to the parent.
- The main agent must do the `whatsapp_send`, never the child: `/approve` looks for the tool call in
  the **parent's** session branch, and the child runs with no `--whatsapp` flag, so it has no
  WhatsApp connection at all.
- Spawning is **requested in prose** (`post-template.md`), not enforced in code — an extension cannot
  spawn a subagent, only a tool call can. That is why the template keeps a self-draft fallback.

## Layout

```
.pi/extensions/whatsapp-pi/     WhatsApp extension (Baileys connection, QR pairing, message relay,
                                whatsapp_send tool, /post and /approve triggers, /approve
                                command, post-template.md pointer, approve.ts publish flow)
.pi/agents/property-draft.md    Drafting subagent: post conventions + output contract (read/bash only)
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
| 2 | Pi agent + subagent | The main agent spawns `property-draft`; the child returns the draft; the parent relays it with `whatsapp_send(message: ...)` |
| 3 | Pi TUI or WhatsApp Note-to-Self | `/approve [facebook\|threads]` — archives the draft to `draft/`, echoes progress to the chat, then publishes |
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
| Agent | pi coding agent (main agent orchestrates; the `property-draft` subagent writes the copy) |
| Publishing | Meta Graph API via `src/facebook.js` (MCP wrapper: `mcp-server/index.js`) |
| Threads publishing | Threads API via `src/threads.js` (container → `threads_publish`, 500-char limit) |
| Storage | Filesystem only (`.pi/whatsapp_auth/` for session creds, `draft/` for archived drafts) |
