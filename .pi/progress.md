# Progress Log — whatsapp-property

## 2026-02-13 — .env cleanup: dead LLM/daemon vars removed

`.env` still carried leftovers from the pre-refactor standalone-LLM design: `AI_PROVIDER`,
`GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `DAEMON_PORT`, plus
`# WhatsApp daemon` / `# DAEMON_RUNTIME_DIR` comments. Nothing in `src/`, `mcp-server/`,
`.pi/extensions/` or the docs read any of them (pi itself writes the copy, and the daemon is
gone), so all six were deleted. Remaining keys: `FACEBOOK_PAGE_ID`,
`FACEBOOK_ACCESS_TOKEN`, `FACEBOOK_GRAPH_URL`, `THREADS_USER_ID`, `THREADS_ACCESS_TOKEN`,
`THREADS_GRAPH_URL`, `NODE_ENV`. Re-verified after the edit: `config.isValid()` true and both
publishers import cleanly.

Live Threads check after wiring creds: `GET /me` → `jjkwieey` (id 29695741200063144), a property
post published (`18199490665402025`, https://www.threads.com/@jjkwieey/post/DgcZqCaEqWt) and left
up for the user to inspect; quota moved 0 → 1 of 250.

## 2026-02-13 — Threads publishing implemented (real API)

Meta's Threads API overview supplied by the user; the placeholder is now a working client.

- `src/threads.js`: two-step publish against `THREADS_GRAPH_URL` (default
  `https://graph.threads.com/v1.0`; `graph.threads.net` also valid):
  `POST /{USER}/threads` (container) → `POST /{USER}/threads_publish` (`creation_id`).
  `media_type` is TEXT, or IMAGE when an `image_url` is passed.
- Guards: missing `THREADS_USER_ID`/`THREADS_ACCESS_TOKEN` → clear error; text outside
  1–500 chars → rejected (500 is the Threads hard limit — do not truncate silently).
- Not supported on purpose: video (needs container-status polling), carousels, replies,
  deletion, `threads_publishing_limit` quota reads. Rate limits for reference: 250
  API-published posts / 1000 replies / 100 deletions per rolling 24h.
- Docs noted: drafts written for Facebook's 2200-char limit will fail on Threads, so the
  skill now tells the agent to stay inside 500 chars when Threads is a possible target.
- Verified with a local mock server (TEXT and IMAGE container bodies, publish body, 501-char
  rejection, clean unconfigured message, Graph 400 error passthrough).
- **Live-verified** with real creds (@jjkwieey, numeric id 29695741200063144): `GET /me` 200,
  `threads_publishing_limit` 0/250, a TEXT post published (`17961007779021766`) and then deleted via
  `DELETE /{post-id}` (200). Token therefore carries threads_basic + threads_content_publish +
  threads_delete. Image path still untested live (needs a public image URL).

## 2026-02-13 — Switch secondary platform: X → Threads

User dropped X (Twitter) as the second publishing target and picked Threads instead. Threshold:
no real API calls yet — Threads stays a placeholder, same as X was, but with env vars reserved.

- `src/x.js` deleted; added `src/threads.js` with the same placeholder contract
  (`postToThreads(message, imageUrl)` → `{ success: false, error }`) plus the TODO for the real
  two-step flow: `POST {THREADS_GRAPH_URL}/{USER_ID}/threads` (container, `media_type` TEXT or
  IMAGE) then `POST .../threads_publish` with `creation_id`.- `src/config.js` — added `threadsUserId`, `threadsAccessToken`, `threadsGraphUrl` (all optional;
  nothing validates them until the publisher is real).
- `.env.example` — reserved `THREADS_USER_ID`, `THREADS_ACCESS_TOKEN`, `THREADS_GRAPH_URL`.
- `/approve` (`.pi/extensions/facebook-aprove/index.ts`) — dialog is now Facebook | Threads and
  dispatches to `postToThreads`.
- `mcp-server/index.js` + `.pi/mcp.json` — new `post_to_threads` tool (text + optional public
  image URL), server is no longer Facebook-only.
- Docs updated: `README.md`, `.pi/handsoff.md`, `.pi/skills/property-post/SKILL.md`.

Confirmed user choices: replace X entirely (no third option); placeholder now, real API later;
scope covers text + image, including an MCP tool.

## 2025-11-30 — Docs: reconcile with draft → /approve publishing flow

Docs still described the agent publishing directly with `post_to_facebook`; the real flow is
`/post` → draft over WhatsApp → human `/approve`. Updated:

- `README.md` — rewrote summary around the approval gate; documented the 4-step flow, the draft
  archive (`draft/YYYY-MM-DD/`), `src/x.js` as an unimplemented placeholder, and the MCP server's
  role as the alternate Facebook path.
- `.pi/skills/property-post/SKILL.md` — workflow step 3 now sends the draft via `whatsapp_send`
  with header + `<<<END OF DRAFT>>>` marker instead of publishing; added explicit "you do not
  publish".
- `.pi/handsoff.md` — layout (facebook-aprove, x.js), flow diagram with platform choice, and new
  gotchas (draft archive is non-fatal on failure; X always fails loudly).
- `.pi/extensions/whatsapp-pi/README.md` — `whatsapp_send` example and recipient rules were
  stale: it advertised phone numbers/JIDs/groups, contradicting the self-only policy enforced in
  `client.ts`. Now documents `me`-only.

## 2025-11-28 — Fix: /approve explicit end marker

- `/approve` previously grabbed the last `whatsapp_send` message starting with `DRAFT` — casual
  WhatsApp chatting after a draft could get published.
- Now requires the message to also contain `<<<END OF DRAFT>>>`; body = between DRAFT header
  line and marker, text after the marker (ambiguity notes) excluded.
- `post-template.md` updated to instruct the agent to append the marker line.
- Old marker-less drafts are rejected with a clear warning (regenerate with /post).

## 2025-11-28 — Refactor: consolidation (no functional change)

- Extension `.pi/extensions/whatsapp-pi` reduced from 5 files → 3:
  - `message-utils.ts` (pure JID/text/media helpers) folded into `client.ts`
  - `noise-filter.ts` (libsignal stdout suppression) folded into `index.ts`
  - `components.ts` (TUI QR pairing modal) kept as-is per user choice
- Line count: 846 → 834. Verified via `node --experimental-strip-types --check`.

## 2025-11-28 — Bug: incoming Note-to-Self not relayed

**Symptom:** messaging yourself did not trigger agent turns.

**Root cause:** WhatsApp delivers self-messages with LID JIDs:
```
remoteJid:   "<my-lid>@lid"               (LID form)
remoteJidAlt:"<number>@s.whatsapp.net"      (phone form)
fromMe: true, addressingMode: "lid"
```
Old `isSelfChat()` required `@s.whatsapp.net` → self-messages silently dropped.

**Fix (`client.ts`):**
1. Store `userLid` from `sock.user.lid` on connect
2. `isSelfChat(jid, userJid, userLid)` now matches both phone-number and LID forms
3. Incoming handler falls back to `remoteJidAlt` when `remoteJid` doesn't match

**Verified live** with temporary debug scripts (reusing existing creds):
- Incoming self-message matched with fixed logic (failed before)
- Sending to both phone JID and LID works; both echo back and pass self-check
- Debug scripts deleted afterward

## 2025-11-28 — Bug: session persistence broken

**Symptom:** after restart, WhatsApp required QR re-pair.

**Root cause:** debug/persistence test scripts opened a second Baileys connection
on the same auth dir while the pi extension was still connected. Concurrent
`saveCreds` writers raced → `creds.json` truncated to 0 bytes (at 10:04).

**Diagnosis steps:**
- Cred files present but `creds.json` = 0 bytes
- Standalone connect test confirmed Baileys persistence itself was fine
- `/whatsapp clear` appeared not to wipe the dir (1706 stale files remained;
  cleanup errors swallowed silently), and in-memory session would resurrect
  stale state anyway

**Resolution (user executed):**
1. Manual wipe: `rm -rf .pi/whatsapp_auth && mkdir .pi/whatsapp_auth`
2. `/whatsapp disconnect` (stops in-memory session)
3. `/whatsapp connect` → fresh QR scan
4. Restart → reconnects without QR. User confirmed fixed.

## 2025-11-28 — Phase 2: /post trigger + /approve publishing

**`/post` trigger (whatsapp-pi extension, `index.ts`):**
- Incoming self-message starting with `/post ` fires an agent turn regardless of relay mode
- Loads `post-template.md` (single template with `{NOTE}` slot), substitutes the note, injects
  as followUp with `triggerTurn: true`; empty note / missing template → error notify, no turn

**Draft flow:** agent generates draft → sends via `whatsapp_send` prefixed `DRAFT — reply approve
to publish` → stops. No auto-publishing (user choice: draft only, wait approval).

**`/approve` command (new extension `.pi/extensions/facebook-aprove/`):**
- No LLM loop: command handler scans `ctx.sessionManager.getBranch()` backwards for the last
  `whatsapp_send` tool call whose message starts with `DRAFT`, strips the header line
- Calls `postToFacebook(text)` (src/facebook.js → Graph API `/{PAGE_ID}/feed`) directly
- Notifies Post ID on success / error on failure

**How publishing works (clarified):** extension only shuttles WhatsApp messages. Publishing is
the main agent (or /approve) calling the `property-post` MCP server → `src/facebook.js` →
Facebook Graph API `POST /{PAGE_ID}/feed` with `.env` page token.

## Lessons learned

1. **Never run live Baileys/debug connections against `.pi/whatsapp_auth` while a
   session is connected.** Copy the auth dir to a temp location for tests.
   Concurrent `useMultiFileAuthState` on the same dir corrupts credentials.
2. WhatsApp now uses LID JIDs (`@lid`) for self-chat — always match both forms
   and use `remoteJidAlt` as fallback.
3. `cleanAuthDir()` swallows errors silently — check the dir contents when
   verifying logout/clear, don't trust the notify message alone.
