# Handsoff — whatsapp-property

Context for any agent (or human) picking up this project cold.

## What this project does

WhatsApp → Pi agent → Facebook pipeline for a real estate agent:

1. Agent messages themselves on WhatsApp (Note-to-Self)
2. The `whatsapp-pi` Pi extension relays messages into the Pi agent conversation
3. `/post <note>` generates a property post draft; `/approve [facebook|threads]` publishes it to
   that platform (Facebook and Threads both live; without the argument the flow asks and you reply
   `/approve facebook` or `/approve threads`). Both triggers work from the Pi TUI or by sending the
   text to your WhatsApp Note-to-Self, and every step is echoed back into the chat.

## Layout

- `.pi/extensions/whatsapp-pi/` — WhatsApp↔Pi bridge (Baileys)
  - `index.ts` — orchestration: `whatsapp_send` tool, `/whatsapp` commands, relay modes
    (notify/auto/off), `/post` and `/approve` triggers, status bar, libsignal noise filter. Its top
    section is pure: `classifyTrigger`, `preview`, `statusBarLabel` and the chat-copy builders
    (`*Notice`) — the wording of everything the extension says lives there, the handlers just call it
  - `client.ts` — Baileys socket manager + pure JID/text/media helpers; self-only policy
  - `components.ts` — TUI QR pairing modal
  - `post-template.md` — thin pointer injected on `/post` (has `{NOTE}` slot): spawn the drafting
    subagent, forward its reply verbatim, fall back to drafting yourself
  - `approve.ts` — the `/approve` publish flow (draft lookup, archive to `draft/YYYY-MM-DD/`,
    platform resolution, publish via `src/`) as a plain exported function; the WhatsApp `/approve`
    trigger calls `approveLastDraft(ctx, { platform, say: waSay })` directly. `waSay()` in
    `index.ts` is the extension's own Note-to-Self sender (coming from the tool or the flow)
- `.pi/agents/property-draft.md` — the drafting role: post conventions, output contract and the
  `DRAFT` + `<<<END OF DRAFT>>>` wrapper. `tools: read, bash`, `spawning: false`,
  `session-mode: standalone`, `auto-exit: true`, no `model` (inherits the parent's)
- `src/facebook.js` — Graph API client (feed post, photo upload, page info)
- `src/threads.js` — Threads API client: two-step publish (create container → `threads_publish`),
  text (500-char hard limit, rejected not truncated) or image via public `image_url`
- `src/config.js` — dotenv config (FACEBOOK_*, THREADS_*)
- `mcp-server/index.js` — `property-post` MCP server exposing `post_to_facebook`,
  `upload_photo`, `facebook_page_info`, `post_to_threads` (configured in `.pi/mcp.json`)
- `.pi/skills/property-post/` — agent-facing skill: post conventions + workflow
- `.pi/progress.md` — dated log of refactors, bugs, fixes, lessons learned
- `.pi/whatsapp_auth/` — Baileys credentials (SENSITIVE; never commit, never share)

## Flow

```
WhatsApp (Note-to-Self)                    Pi TUI / main agent
────────────────────────                   ─────────────────────
/post <note>  ──► extension trigger ─┬─► spawn property-draft subagent (child pane)
                                     │        └─ draft text back (parent unchanged)
                                     ▼
              ◄── "⏳ Generating draft for: …" ── waSay() (no LLM turn)
              ◄── parent forwards ── whatsapp_send(message: ...) verbatim
                                     │        └─► "✅ Draft ready. Reply /approve facebook or
                                     │             /approve threads." (sent by the tool)
              /approve [platform] ─► ok? ─┬─► Facebook: src/facebook.js ─► Graph API ─► Page feed
                                          └─► Threads: src/threads.js ─► Threads API ─► profile
                     + archives draft ─► draft/YYYY-MM-DD/draft-<date>-<time>.md
                     + echoes ─► "Publishing draft to …" / "✅ Published … Post ID: …" / "❌ …"
```

## Key facts / gotchas

- WhatsApp uses **LID JIDs** (`@lid`) for self-chat; `isSelfChat()` in `client.ts` matches
  both phone-number and LID forms, with `remoteJidAlt` fallback. Don't simplify it back to
  `@s.whatsapp.net` only.
- Sending/receiving is hard-restricted to the user's own Note-to-Self chat. The restriction is
  structural, not validated: `sendTextMessage(text)` / `sendMediaMessage(path, caption)` take no
  target and resolve the self JID themselves, so there is no way to address another chat.
- Both the phone's notes and the agent's replies arrive in that chat as *sent by you*, so every
  outgoing message is tagged `[AI] ` by `markAgent()` in `index.ts` (`waSay` acks, the
  `whatsapp_send` text, media captions). The tag is applied to the bytes handed to Baileys, never to
  the tool argument — so a tagged draft still starts with `DRAFT` in the session record and `/approve`
  keeps working. `/whatsapp send` from the TUI is a manual human send and stays untagged.
- Never open a second Baileys connection on `.pi/whatsapp_auth` while pi is running —
  concurrent `saveCreds` corrupts `creds.json` (this broke persistence once; see progress.md).
- The QR code is generated on a Baileys callback that fires *after* `connect()` resolves, and
  `WhatsAppStatusComponent` caches its first render (nothing calls `invalidate()`). Open the modal
  only once a code exists — `client.waitForQr()` — or it shows "Connecting..." with no QR and never
  repaints (that was the fresh-pairing bug fixed on 2026-12-03).
- `emit("error")` with no listener **throws**, so any statement after it in the same block is dead:
  `connect()`'s catch used to skip `scheduleReconnect()` and a failed connect never retried. Keep
  the `listenerCount("error")` guard and the ordering there, and keep index.ts's error listener.
- The **main agent must do the `whatsapp_send`**, never the drafting child. `/approve` finds the
  draft by scanning the *parent's* session branch for the `whatsapp_send` tool call; a child's call
  lands in the child's own session and is invisible to it. The child also cannot send: it runs
  `pi --session … --model … --thinking …` with no `--whatsapp` flag, and Baileys auto-connects only
  behind that flag — so no second connection touches `.pi/whatsapp_auth/`.
- The child's reply is the whole WhatsApp message. The parent forwards it **verbatim**; an edit
  that breaks the marker fails safe — `/approve` refuses to publish rather than publishing a
  mangled draft. The child has `read`/`bash` only, so it cannot send or publish on its own.
- The draft header line is `DRAFT — reply /approve to publish`. A plain-text "approve" is *not* the
  trigger: it reaches the model, which must not publish (the MCP publishers exist, so the template
  says so explicitly). Only `/approve` dispatches the command.
- `/approve` requires the last `whatsapp_send` call to start with `DRAFT` **and** contain the
  explicit end marker `<<<END OF DRAFT>>>`; the body between the header line and the marker is
  what gets published. Anything after the marker (e.g. ambiguity notes) is excluded, so casual
  WhatsApp chatting after a draft can no longer confuse it.
- A WhatsApp message matching `/approve` or `/approve <arg>` runs the publish flow **directly**
  (function call on the live session ctx), the same way `/post` works. The earlier version
  re-dispatched the slash command with `pi.sendUserMessage(text, { expandPromptTemplates: true })`
  (which `dist/core/agent-session.js:1640` does route to command handlers) and appeared to do
  nothing — errors were swallowed by `emitError`. Keep it a direct call; the trigger passes `say:
  waSay` so progress reaches the chat, and `.catch()`s into a chat-visible failure. Chat feedback
  never goes through the model: a WhatsApp ack is not a `whatsapp_send` tool call, so it cannot be
  mistaken for a draft.
- Bare `/approve` from WhatsApp replies with the two platform options (the TUI command keeps the
  dialog). `facebook|fb|page` and `threads|th` are accepted; an unknown argument replies instead of
  publishing. A draft over 500 characters is refused for Threads before any API call.
- `/approve` archives every accepted draft to `draft/<date>/` before publishing; a save failure is
  non-fatal (notify + continue). `draft/` is gitignored.
- Threads is a **two-step** Meta API flow against `graph.threads.com` (or `graph.threads.net`),
  not `graph.facebook.com`: `POST /{USER_ID}/threads` to create a media container, then
  `POST /{USER_ID}/threads_publish` with `creation_id`. `THREADS_GRAPH_URL` defaults to
  `https://graph.threads.com/v1.0`; creds are `THREADS_USER_ID` + `THREADS_ACCESS_TOKEN`
  (threads_basic, threads_content_publish).
- Threads text is capped at **500 characters** — `postToThreads` rejects longer drafts rather than
  truncating, so typical property drafts (written for Facebook's 2200) will fail there. Image posts
  need a public `image_url` (no third-party upload endpoint); video is not supported by this client
  (it requires polling the container status first). Profile cap: 250 published posts per rolling 24h.
- Both publishers return `{ success, postId }` or `{ success: false, error }`; Graph API errors come
  back as objects and are flattened by `src/graph-error.js` to
  `"<message> (code <code>/<subcode>, <type>)"`, so `/approve`'s `❌ ... failed:` notify shows the
  real cause (e.g. `code 190/463, OAuthException` for an expired token).
- `.env` is read once per process (`src/config.js`, `override: true`). Editing `.env` does **not**
  affect a running pi process or its spawned `mcp-server` — restart pi after rotating a token.
- Publishing requires `.env` with `FACEBOOK_PAGE_ID` + `FACEBOOK_ACCESS_TOKEN`
  (pages_manage_posts permission), and for Threads `THREADS_USER_ID` + `THREADS_ACCESS_TOKEN`.
- `.env` is minimal on purpose: Facebook, Threads, `NODE_ENV`. The old `AI_PROVIDER` / `GEMINI_*` /
  `OPENROUTER_*` / `DAEMON_PORT` keys were dead (pi writes the copy, no daemon exists) and were
  removed — don't reintroduce an LLM-provider block; a test token also lives there, so never commit it.
- Threads is live-verified: `GET /me` → `jjkwieey` (id `29695741200063144`), real post + `DELETE`
  both 200. The image path is still unverified end-to-end (needs a public image URL).

## Setup from scratch

1. `npm install`
2. Copy `.env.example` → `.env`, fill Facebook Page ID + token (and Threads user ID + token for
   Threads publishing)
3. Start `pi`, run `/whatsapp connect`, scan QR with phone
4. Message yourself `/post Modern 3BR condo KLCC, 1200sqft, RM850k` to test
