# Handsoff — whatsapp-property

Context for any agent (or human) picking up this project cold.

## What this project does

WhatsApp → Pi agent → Facebook pipeline for a real estate agent:

1. Agent messages themselves on WhatsApp (Note-to-Self)
2. The `whatsapp-pi` Pi extension relays messages into the Pi agent conversation
3. `/post <note>` generates a property post draft; `/approve` publishes it to a Facebook Page

## Layout

- `.pi/extensions/whatsapp-pi/` — WhatsApp↔Pi bridge (Baileys)
  - `index.ts` — orchestration: `whatsapp_send` tool, `/whatsapp` commands, relay modes
    (notify/auto/off), `/post` trigger, status bar, libsignal noise filter
  - `client.ts` — Baileys socket manager + pure JID/text/media helpers; self-only policy
  - `components.ts` — TUI QR pairing modal
  - `post-template.md` — prompt template injected on `/post` (has `{NOTE}` slot)
- `.pi/extensions/facebook-aprove/` — `/approve` slash command; publishes the last
  `DRAFT` whatsapp_send call directly via `src/facebook.js`, no LLM turn
- `src/facebook.js` — Graph API client (feed post, photo upload, page info)
- `src/config.js` — dotenv config (FACEBOOK_PAGE_ID, FACEBOOK_ACCESS_TOKEN, GRAPH_URL)
- `mcp-server/index.js` — `property-post` MCP server exposing `post_to_facebook`,
  `upload_photo`, `facebook_page_info` (configured in `.pi/mcp.json`)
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
                              /approve ─► facebook.js ─► Graph API ─► Page feed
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
- Publishing requires `.env` with `FACEBOOK_PAGE_ID` + `FACEBOOK_ACCESS_TOKEN`
  (pages_manage_posts permission).

## Setup from scratch

1. `npm install`
2. Copy `.env.example` → `.env`, fill Facebook Page ID + token
3. Start `pi`, run `/whatsapp connect`, scan QR with phone
4. Message yourself `/post Modern 3BR condo KLCC, 1200sqft, RM850k` to test
