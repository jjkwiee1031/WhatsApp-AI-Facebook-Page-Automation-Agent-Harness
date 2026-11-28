# Progress Log — whatsapp-property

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
Facebook Graph API v21.0 `POST /{PAGE_ID}/feed` with `.env` page token.

## Lessons learned

1. **Never run live Baileys/debug connections against `.pi/whatsapp_auth` while a
   session is connected.** Copy the auth dir to a temp location for tests.
   Concurrent `useMultiFileAuthState` on the same dir corrupts credentials.
2. WhatsApp now uses LID JIDs (`@lid`) for self-chat — always match both forms
   and use `remoteJidAlt` as fallback.
3. `cleanAuthDir()` swallows errors silently — check the dir contents when
   verifying logout/clear, don't trust the notify message alone.
