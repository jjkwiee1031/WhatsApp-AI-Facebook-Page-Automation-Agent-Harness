# Handsoff — whatsapp-property

Context for any agent (or human) picking up this project cold.

## What this project does

WhatsApp → Pi agent → Facebook pipeline for a real estate agent:

1. Agent messages themselves on WhatsApp (Note-to-Self)
2. The `whatsapp-pi` Pi extension relays messages into the Pi agent conversation
3. `/post <note>` generates a property post draft; `/approve` publishes it to the platform you
   pick (Facebook and Threads both live)

## Layout

- `.pi/extensions/whatsapp-pi/` — WhatsApp↔Pi bridge (Baileys)
  - `index.ts` — orchestration: `whatsapp_send` tool, `/whatsapp` commands, relay modes
    (notify/auto/off), `/post` trigger, status bar, libsignal noise filter
  - `client.ts` — Baileys socket manager + pure JID/text/media helpers; self-only policy
  - `components.ts` — TUI QR pairing modal
  - `post-template.md` — prompt template injected on `/post` (has `{NOTE}` slot)
- `.pi/extensions/facebook-aprove/` — `/approve` slash command; archives the last `DRAFT`
  whatsapp_send call to `draft/YYYY-MM-DD/`, asks which platform to use, then publishes via
  `src/facebook.js` or `src/threads.js` (no LLM turn)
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
WhatsApp (Note-to-Self)                    Pi TUI
────────────────────────                   ──────
/post <note>  ──► extension triggers turn ─► agent drafts post
              ◄── draft sent back          │
                                           ▼
              /approve ─► pick platform ─┬─► Facebook: src/facebook.js ─► Graph API ─► Page feed
                                         └─► Threads: src/threads.js ─► Threads API ─► profile
                     + archives draft ─► draft/YYYY-MM-DD/draft-<date>-<time>.md
```

## Key facts / gotchas

- WhatsApp uses **LID JIDs** (`@lid`) for self-chat; `isSelfChat()` in `client.ts` matches
  both phone-number and LID forms, with `remoteJidAlt` fallback. Don't simplify it back to
  `@s.whatsapp.net` only.
- Sending/receiving is hard-restricted to the user's own Note-to-Self chat.
- Never open a second Baileys connection on `.pi/whatsapp_auth` while pi is running —
  concurrent `saveCreds` corrupts `creds.json` (this broke persistence once; see progress.md).
- `/approve` requires the last `whatsapp_send` call to start with `DRAFT` **and** contain the
  explicit end marker `<<<END OF DRAFT>>>`; the body between the header line and the marker is
  what gets published. Anything after the marker (e.g. ambiguity notes) is excluded, so casual
  WhatsApp chatting after a draft can no longer confuse it.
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
  back as objects, so `/approve`'s `❌ ... failed:` notify can render "[object Object]" — read the
  console log for details.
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
