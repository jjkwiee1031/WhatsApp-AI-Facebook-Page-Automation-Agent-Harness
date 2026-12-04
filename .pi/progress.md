# Progress Log — whatsapp-property

## 2026-12-03 — Extension-wide redundancy pass

**Goal:** after `waSay`/`sendTextMessage` and the redundant `to` target came up, audit the whole
`.pi/extensions/whatsapp-pi/` tree for that class of problem — parameters, fields, strings and
constants that exist in more than one place and can therefore disagree.

**Shipped, one commit per theme:**
- **Self-only target removed.** Sending was addressable but had exactly one legal value, so
  `sendTextMessage(text)` / `sendMediaMessage(path, caption)` now resolve the self JID themselves.
  Deleted `formatJid`, `resolveSelfJid`, `SELF_ONLY_ERROR`, both outgoing `isSelfChat` calls,
  `isSelfChat`'s unused `userLid` default and `SendResult.toJid`. The tool lost its `to` field, so the
  model can no longer name a recipient at all; `/whatsapp send` takes only a message. Docs updated in
  README, extension README, AGENTS.md, handsoff, `property-post/SKILL.md`, `post-template.md` and the
  relay prompt copy.
- **One outgoing text path** (`sendToSelf`), so a new call site cannot forget the `[AI]` tag. The
  media caption and the human-typed `/whatsapp send` still tag/omit deliberately, documented inline.
- **client.ts dedupe:** the two send methods shared a body → `readySock()` + `dispatch(sock, content)`,
  preserving the not-connected-before-file-missing error order. `getStatus().currentQrAscii` and
  `getQrCode().ascii` were the same field (and `getQrCode().raw` had no consumer) → accessor and field
  deleted; the qr handler now takes one status snapshot. `sentMessageIds` was unbounded while the
  message store was capped → both use `RECENT_MESSAGE_LIMIT`.
- **One source per constant:** `RELAY_MODES` (as const) is now also the type, with the flag default,
  the usage text and the flag description derived from it and `isRelayMode()` replacing two casts;
  `WHATSAPP_SEND_TOOL` is exported by `approve.ts` (which scans for it) and used for the tool
  registration; `components.ts` imports `WhatsAppConnectionStatus` instead of re-declaring it;
  `src/threads.js` exports `MAX_TEXT_CHARS`, which `approve.ts` uses instead of its own 500.
- **One surface per event:** the connected/qr events and `/post` each reported to the TUI *and* the
  chat, and `approve.ts`'s `report()` did `ui.notify` + `say` for every step. Each now reports once
  (chat when a `say` exists, TUI otherwise; `waSay` already falls back to a TUI notify while offline).

**Rejected:** splitting the extension into modules (`session-ui`, `triggers`, `commands`). It needs a
real second caller to earn a seam, and the pure top section of `index.ts` already provides one.

**Verified:** `node --experimental-strip-types --check` on all four extension files plus the JS gates,
and a `grep` sweep for each removed name (`toJid`, `formatJid`, `resolveSelfJid`, `SELF_ONLY_ERROR`,
`getQrCode`, `MESSAGE_STORE_LIMIT`) coming back empty. The earlier index.ts pass had the stronger
check (extracted-source equivalence + literal-multiset diff); this pass was syntax + diff by request.
Not exercised: live WhatsApp send/receive (a second socket on `.pi/whatsapp_auth/` forces a re-pair).

## 2026-12-03 — Fixes found by that audit

Three defects the redundancy pass surfaced, each a separate commit:

1. **A failed connect never retried.** `connect()`'s catch emitted `"error"` *before*
   `scheduleReconnect()`; nothing listened (index.ts wired only statusChange/qr/connected/
   disconnected/message), and Node throws on an unlistened `"error"` — so the throw aborted the block
   and the retry on the next line never ran. Retry is scheduled first, the emit is guarded by
   `listenerCount("error")`, and index.ts listens and surfaces the message. Verified by reproducing
   the throw-then-skip ordering in plain node.
2. **`/whatsapp qr` opened a modal with no QR.** The code arrives on a Baileys callback after
   `connect()` resolves and the component caches its first render, so a fresh pairing showed
   "Connecting..." and never repainted. `client.waitForQr()` waits for the code (null on timeout) and
   the command opens the modal only once it exists. Verified against the real class: timeout → null,
   callback → code, already-known → immediate, zero listeners left in all three.
3. **Unbounded `sentMessageIds`.** Folded into the client dedupe commit above.

## 2026-12-03 — `index.ts` cleanup: trigger classifier + one home for chat copy

**Goal:** `index.ts` mixed wiring with copy and control flow: a 70-line `client.on("message")`
handler branching inline on two regex/startsWith checks, the truncation rule written twice (and
drifting — the relay copy re-implemented `preview()` plus a `[Media/Attachment]` fallback), and
seven long reply literals built inline inside handlers.

**Shipped (no behavior change):**
- `classifyTrigger(text)` → `{ kind: "approve" | "post" | "relay" }`, holding the exact old
  semantics (approve only on the anchored regex against `text.trim()`; post on `text.startsWith`;
  everything else, including `/post` with no note and `/approve foo bar`, is relay).
- `preview(text, fallback)` — one truncation rule, `PREVIEW_MAX = 60`; the relay path now passes
  `MEDIA_PLACEHOLDER` instead of rebuilding the rule.
- `statusBarLabel()` — the connected/cold label+colour decision, previously computed twice in
  `updateStatus()`.
- `qrPairingNotice` / `connectedNotice` / `generatingDraftNotice` / `incomingNotice` / `statusNotice`
  / `DRAFT_READY_NOTICE` — every string the extension sends, in the file's pure top section,
  next to the triggers that select it. Handlers are now one-line calls.

**Rejected:** splitting into new modules (session-ui / triggers / commands). It needed a new
importable seam to be worth it, and the user asked for in-file cleanup only; the pure top section
is already the seam if that changes later.

**Verified:** `node --experimental-strip-types --check`. String-literal multiset diffed old vs new
(extracted from `git show HEAD:`): identical except the intended changes — the deduped
`${}...`, the new `"approve"/"post"/"relay"` union literals, the `Pick<>` keys, and two type-level
`"success"`/`"warning"` from the new return type. Behavior equivalence run against the pre-refactor
expressions (copied from the old file) over the extracted real source: `preview` for every length
0–70 on both paths, `classifyTrigger` on 25 inputs incl. empty/whitespace/`null`, `statusBarLabel`
on 4 statuses × 4 user shapes → `EQUIVALENT — 0 diffs`. Live WhatsApp path not exercised.

## 2026-12-03 — `[AI]` tag separates agent messages from phone notes

**Goal:** the Note-to-Self chat holds both the human's `/post` notes and the agent's replies, and
Baileys marks both as sent by the user — the agent's output was indistinguishable from the phone's.

**Design:** tag at send time, not in the tool argument. `markAgent()` in `whatsapp-pi/index.ts`
prepends `[AI] ` to every string handed to the client (the `waSay()` acks, the `whatsapp_send` text,
media captions) and is idempotent, so a value the model already tagged is not tagged twice. Because
the tag is applied *after* the tool call is recorded, `extractLastDraft()` still sees a message that
starts with `DRAFT` and the published body stays untagged — the 5 characters never reach Facebook or
Threads (relevant for the 500-char Threads cap). The tool description says the extension adds the
tag, so the model does not add its own.

**Rejected:** tagging inside `client.ts` (`sendTextMessage`) — would have caught `/whatsapp send`
too, but puts a presentation concern in the transport and would tag a human-typed command with `[AI]`.
A tag on the draft only was asked for and declined: all agent messages carry it.

**Verified:** `node --experimental-strip-types --check` on `index.ts` and `approve.ts`;
`git diff` shows exactly four call sites plus the constant. Live send not exercised (no Baileys
connection opened — a second socket on `.pi/whatsapp_auth/` forces a re-pair).

## 2026-12-03 — Chat interaction for /post and /approve

**Goal:** the WhatsApp side should talk back — acknowledge the note, say how to approve, echo the
publish steps — without spending an LLM turn on it.

**Design:** the extension owns the replies (`waSay()` → `client.sendTextMessage("me", …)`, the same
Note-to-Self path as the `whatsapp_send` tool; falls back to a TUI notify while disconnected). Acks
are not tool calls, so they can't be mistaken for a draft by the draft scanner.

**Shipped (P1–P3):**
- `/post <note>` → `⏳ Generating draft for: <preview>` + `then reply /approve facebook or /approve threads`,
  sent **before** the follow-up turn that spawns the drafting child.
- `whatsapp_send` appends `✅ Draft ready. Reply /approve facebook or /approve threads.` when the
  message it just sent contains `<<<END OF DRAFT>>>` — deterministic, no template compliance needed.
- `/approve [platform]`: `parseApprovePlatform()` accepts `facebook|fb|page` and `threads|th|thread`;
  `approveLastDraft(ctx, { platform, say })` skips the dialog when given, and with `say` replies
  `Which platform?\n/approve facebook\n/approve threads` instead of opening the TUI dialog. Unknown
  argument → reply, no publish. TUI command takes the same argument; dialog stays the
  no-argument/ no-`say` path.
- Publish steps echoed to the chat: `Publishing draft to Facebook...` → `✅ Published to Facebook.
  Post ID: …` / `❌ … publish failed: <message (code/subcode, type)>`.
- Pre-flight: a draft longer than 500 characters is refused for Threads before the API call
  (`postToThreads` would fail loudly anyway, this just saves the round-trip).

**Verified:** `--experimental-strip-types --check` on both extension files; scripted fake-ctx runs —
bare `/approve` with `say` → options message only (no dialog, no publish), TUI path without `say` →
dialog + `No platform selected`, 611-char body + threads → refusal with no API call, empty history →
`No publishable draft found`. A real Facebook publish of the throwaway draft succeeded
(`1301541209713849_122126921841504689`, deleted afterwards with `DELETE /{post-id}`); test archives
and test scripts removed.

## 2026-12-03 — WhatsApp `/approve` calls the flow directly (`whatsapp-pi/approve.ts`)

**Bug:** sending `/approve` to Note-to-Self did nothing. The handler in `whatsapp-pi/index.ts`
re-dispatched the slash command (`pi.sendUserMessage("/approve", { expandPromptTemplates: true })`),
which is supposed to reach `_tryExecuteExtensionCommand` (`dist/core/agent-session.js:1640`) but never
produced the draft archive or the platform dialog, and any error inside it was swallowed by
`emitError` and invisible on the WhatsApp side.

**Fix:** the publish flow moved out of the command into **`.pi/extensions/whatsapp-pi/approve.ts`**
(`extractLastDraft`, `saveDraftToMarkdown`, `selectPlatform`, exported `approveLastDraft(ctx)`).
The WhatsApp trigger now calls `approveLastDraft(ctx)` directly — same shape as `/post`: message
handler → function, no prompt round-trip — and `.catch()`es into a WhatsApp-visible notify.
`.pi/extensions/facebook-aprove/index.ts` is now a thin `registerCommand("approve")` wrapper over
the same function, so TUI and WhatsApp can't drift. Context type is
`Pick<ExtensionContext, "ui" | "sessionManager">`, which both the command ctx and the live
session ctx satisfy.

**Verified:** `--experimental-strip-types --check` on all three extension files + `node --check` on
`src/`. Behaviour exercised with a fake ctx (branch containing a `whatsapp_send` DRAFT + end marker):
marker-less chatter and empty history → `null`; full flow → archived to
`draft/YYYY-MM-DD/draft-*.md`, notified, published and the real Threads OAuth failure surfaced as
`❌ Threads publish failed: … (code 190/0, OAuthException)` — which is also the new
`formatGraphError` output. Test files removed afterwards.

**Follow-up:** `/approve` had only that one caller left, so `.pi/extensions/facebook-aprove/` was
deleted and its `registerCommand("approve")` moved into `whatsapp-pi/index.ts` (4 lines over
`approveLastDraft`). One extension owns the flow; TUI `/approve` still exists, WhatsApp `/approve`
now calls the function directly.

## 2026-12-03 — Graph errors are strings; “OAuthException” diagnosed

**Bug report:** `/approve` on Facebook printed `❌ Facebook publish failed: [object Object] ... OAuth exception`.

**Root cause:** nothing in the code — an **expired** page token. Shell env and the `mcp-server` procs
still carried a token whose `debug_token` said *“Session has expired on Wed 02-Dec-26 02:00:00 PST”*
(code 190 / subcode 463). `.env` had been refreshed 40 min **after** pi started, and `src/config.js`
reads `.env` once at import (`override: true`, so ambient vars no longer shadow it) — the running pi
process kept publishing with the token captured at startup. Re-running `/approve` or reloading the
session never re-reads `.env`; only restarting pi (which respawns the MCP server) does. Verify a token
with `GET /debug_token`; a short-lived PAGE token has an `expires_at` minutes-to-hours out.

**Shipped:** `src/graph-error.js` — `formatGraphError()` flattens `error.response.data.error` to
`"<message> (code <code>/<subcode>, <type>)"`, used by all five failure paths in `src/facebook.js`
(feed post, photo upload, page info) and `src/threads.js` (replacing its private `apiError`).
`/approve` and the MCP tools now surface the reason instead of `[object Object]`.

**Verified:** `node --check` on the three files; unit-shaped calls for object/`Error`/string inputs;
end-to-end with a bad token (`.env` moved aside, env vars supplied, `.env` restored and `cmp`-checked
identical) → `{"success":false,"error":"Malformed access token (code 190, OAuthException)"}`.
A live publish with the valid token succeeded earlier the same day (`1301541209713849_122126906313504689`).

## 2026-12-03 — Drafting delegated to the `property-draft` subagent

**Goal:** the main agent orchestrates instead of writing copy. `/post` now spawns a drafting child and
relays its text.

**Design constraint (drove everything):** `/approve` finds the draft by scanning the **parent's**
session branch for a `whatsapp_send` tool call (`facebook-aprove/index.ts:35`). A child's send lands
in the child's own session → invisible. The child also *cannot* send: it launches as
`pi --session … --model … --thinking …` (no `--whatsapp`, `maestro/adapters/pi/launch.ts:838`) and
Baileys auto-connects only behind that flag (`whatsapp-pi/index.ts:399`) — so no second connection on
`.pi/whatsapp_auth/`, no `creds.json` corruption. **⇒ child writes text, parent does the
`whatsapp_send`.**

**Shipped:**
- `.pi/agents/property-draft.md` (new project role): conventions + output contract moved out of
  `post-template.md`, which is now a thin pointer (spawn → forward verbatim → self-draft fallback).
  `tools: read, bash`, `spawning: false`, `session-mode: standalone`, `auto-exit: true`,
  `thinking: medium`, no `model` → inherits the parent's. No send/publish tool reachable by the child
  (`--tools` allowlist).
- Draft header line is now `DRAFT — reply /approve to publish` — a plain-text "approve" is not the
  trigger; the template explicitly forbids publishing via the MCP tools.
- Failure is fail-safe: if the marker does not survive the parent's relay, `/approve` refuses rather
  than publishing something mangled.

**Verification — round 1** (3 children, the 2026-02-13 note, deepseek-v4.1-flash:free, 20/21/28s):
header+marker+trailer 3/3, verbatim labels 3/3, disclaimer 3/3, zero banned phrases (scarcity,
market claims, "walking distance"), body 851/868/894 (band 800–1200), hook 54 chars 3/3,
hashtags identical 6-tag set 3/3 — **and that last one was the bug.**

**Defect D1 — the hashtag cap contradicted the policy** (inherited from the old template, not
introduced by this change): "3–6 tags" vs an ordered policy yielding 3 fixed + up to 5 note
features = up to 8. Supplied features were silently dropped (`#LRTConnected`, `#3BedroomCondo`);
child 1 said so in its own trailer. All three runs emitted the same 6 tags, which is exactly why
2026-02-13 logged "identical 3/3" as a pass — the cap was masking the conflict, not solving it.
Fix: `3–8`, "include every one that applies, never drop a supplied feature", plus an explicit
"a note supplying all five yields 8 tags".

**Verification — round 2** (3 fresh children): 8 tags incl. `#LRTConnected` + `#3BedroomCondo` 3/3,
body 829/836/846, all other axes still 3/3. D1 closed.

**Defect D2 — the length rule was unverifiable.** The role demanded a real count; round 1 children
reported none or a wrong one (claimed 930, actual 894). Round 2 children all reported a number,
and the deltas were **systematic, not random**: +36, +38, +38, +36 vs a defined slice — a definition
mismatch with no way for the reader to tell. Reverted: the child no longer reports a count; the
parent counts the body itself and flags a mismatch/out-of-band length **without editing the draft**.
`tools: read, bash` stays because the child still needs `wc -c` to *hit* the band.

Also closed in round 2: child 1 emitted bare bullets (`• Near LRT`) where the convention says
`• Label: value` (1/3 drift) → rule now says every bullet carries a label and a value.

**Integration test (the gate, not a re-implementation):** all 6 collected child drafts replayed
through the real `extractLastDraft` with a `subagent` tool call *and* the later `whatsapp_send` in the
branch → 6/6 ACCEPTED, extracted body byte-identical to the source, 0 accidental publishes. A
`subagent` call whose *task argument* contained a `DRAFT`+marker block is ignored (lookup matches
`name === "whatsapp_send"` only), so a note quoting the marker cannot spoof a draft.

**Not verified live:** a real WhatsApp `/post` → child → relay → `/approve` → publish round trip
(needs the paired phone). Costs: one extra pi process per note (~20–35s), WhatsApp reply now waits on
the child.


## 2026-12-03 — `/approve` over WhatsApp (trigger, not just TUI)

**Problem:** `/approve` only worked from the Pi TUI. Typing `/approve` in Note-to-Self did nothing —
`registerCommand` handlers are dispatched *only* by `session.prompt()` with
`expandPromptTemplates: true` (`dist/core/agent-session.js:1627`, before model/API-key validation at
`:1690`). Every incoming WhatsApp message travels `pi.sendMessage(..., { deliverAs: "followUp" })`
(`whatsapp-pi/index.ts`), which is a *custom* message straight to the model — it never reaches the
command dispatcher. So the text `/approve` was relayed to the LLM, which has the `property-post`
MCP tools and could have published **without** the `DRAFT` + `<<<END OF DRAFT>>>` gate, the archive,
or the platform pick. `/post` worked only because whatsapp-pi hard-codes that prefix and injects its
own template.

**Fix:** `.pi/extensions/whatsapp-pi/index.ts` — a `msg.text?.trim() === "/approve"` branch (above
the `/post` branch, before relay) calls
`pi.sendUserMessage("/approve", { expandPromptTemplates: true })` and returns. That is the one path
into the registered command, and it costs no LLM turn: dispatch returns "handled" before
`_startRun`, so nothing is appended to the transcript.

**Verified (SDK probe, both directions):** a `DefaultResourceLoader` session with a factory
registering a throwaway `probetest` command —
`api.sendUserMessage("/probetest hello", { expandPromptTemplates: true })` → handler fired with
`args: "hello"` and `ctx.ui.select` present, **0 agent runs**;
same call **without** `expandPromptTemplates` → handler not fired (control). Not verified live: a
real WhatsApp round trip (needs a paired phone) — the intercept is 4 lines and the dispatch
mechanism is the part that was in question.

**Known limit:** the platform dialog still opens in the Pi TUI, so an approval sent from WhatsApp
blocks until someone is at the terminal. Passing a platform (`/approve threads`) is the obvious
next step if that bites.

Docs updated: `README.md`, `.pi/handsoff.md`, `.pi/skills/property-post/SKILL.md`,
`.pi/extensions/whatsapp-pi/README.md`.

## 2026-02-13 — Draft conventions pinned in post-template.md (consistency test)

Ran a variance test: three standalone pi children, identical prompt (read `post-template.md` +
`property-post` skill, note = "Modern 3BR condo at KLCC, 1200 sqft, fully furnished, high floor,
asking RM850k, near LRT, foreigner-friendly"), Facebook-length, no send/publish.

**Stable:** header line, `<<<END OF DRAFT>>>` marker and trailing ambiguity note in 3/3 (so
`/approve` accepts all three); section order; `1,200 sq ft` / `RM850,000` normalization; all 8 note
facts present; no invented structured attributes.

**Unstable:** body 1,089–1,466 chars (±17%); hashtag sets 8/10/11 with only 4 tags common to all
three (pairwise overlap 4/14, 6/15, 7/12); section labels and emoji varied ("📍 Property Details"
vs emoji-per-field vs "📐 Property details"); CTA wording differed in all three; only 1/3 emitted
the owner-verification disclaimer.

**Accuracy risk:** all three stretched "near LRT" into "walking distance"/"just minutes", and two
added unsupplied market claims ("proven rental demand", "units are the first to go", "won't sit
long", "most liquid property markets"). The skill's "do not invent facts" held for structured
fields but leaked into marketing filler.

Fix (user's call: template, not skill): `post-template.md` now pins the shape — exact labels, a
hook ≤70 chars, `📍 Property Details` / `✨ Highlights` / `📲 Interested?` verbatim, the
verification line verbatim, an ordered hashtag policy (location → city-property →
type-for-sale → note features by precedence), a 800–1,200 char band, and a traceability rule that
keeps unsupplied details and market/scarcity claims out. `property-post/SKILL.md` step 2 now points
at the template instead of restating a shape, so the template stays the single source of truth.

Re-ran the identical 3-way test twice to measure the fix (same note, same model, fresh sessions):

| axis | unpinned | after pinning | after 2 fixes |
| --- | --- | --- | --- |
| verbatim labels | 1/3 | 3/3 | 3/3 |
| verification disclaimer | 1/3 | 3/3 | 3/3 |
| unsupplied claims | 10 hits in 3 runs | 0 | 0 |
| hashtags | 10/8/11, 4 common of 16 | 6/6/6, 5 of 7 common | identical in 3/3 |

> **Superseded in part (2026-12-03).** The "identical in 3/3" hashtag result was produced under a
> `3–6 tag` cap that conflicted with the ordered policy (3 fixed + up to 5 note features = up to 8),
> so supplied features like `#LRTConnected` and `#3BedroomCondo` were being dropped consistently.
> The cap is now `3–8` in `.pi/agents/property-draft.md`. The other axes in this table still hold.
| body chars | 1089/1170/1466 | 779/823/950 | 911/956/808 |

The middle round exposed two defects in the new rules, both fixed: `#<Location>Property` was
ambiguous (literal `#KLCCProperty` vs the example `#KualaLumpurProperty` — runs split 2:1), now
`#<City>Property` spelled out as the city, not the district; and children *estimated* body length
(779 while claiming 813, 950 while claiming 984), so the template now demands a real count
(`printf %s "$body" | wc -c`, aim ~900).

Round 3 passed every criterion: all three bodies in band (808–956, 148-char spread), labels and
disclaimer verbatim, zero unsupplied claims, and byte-identical hashtag lines across all three runs.
Residual variance is prose only — hook wording (47–53 chars) and one run's soft filler ("prime KLCC
address", "elevated views over the city", "well-appointed living space") that the rules do not yet
cover.

Also found during the run: the Threads and Facebook tokens had both expired (Graph `190`), so
`/approve` fails on both platforms until long-lived tokens are issued.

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

## 2026-12-04 — Chore: scrub personal identifiers from the repo

**Why:** a real phone number (and the account LID) sat in a code comment and in a
debug transcript in this file — `client.ts` JID example and the LID-JID bug entry above.

**What changed:** both literals replaced with placeholders (`<number>`, `<device>`,
`<my-lid>`). No logic touched: `jidToNumber`/`isSelfChat` are unchanged, only example text.
The number had already been pushed to the public remote, so history was rewritten too
(`git filter-repo --replace-text`) and `main` force-pushed. **Commit hashes before this
entry are therefore not the same as any older clone's** — re-clone rather than pull.

**Verified:**
- `git cat-file --batch-all-objects --batch | grep <number>` → 0 matches locally
- every commit in every ref grepped for both identifiers → no hits
- pre/post trees diffed (temp clone of a pre-rewrite bundle) → only the two placeholder
  lines differ, so the rewrite dropped no work
- `node --experimental-strip-types --check .pi/extensions/whatsapp-pi/client.ts` → OK
- old SHAs are still fetchable from GitHub by URL (unreferenced objects); accepted as-is
