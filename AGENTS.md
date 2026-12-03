# AGENTS.md

**whatsapp-property** — an AI harness built around the pi coding agent. WhatsApp Note-to-Self is
the input channel, pi writes the property post, and a human `/approve` gate publishes it to a
Facebook Page or Threads.

**Read [`.pi/skills/property-post/SKILL.md`](.pi/skills/property-post/SKILL.md) first** — it owns the
flow (note → draft → approval → publish), the post conventions, and the exact draft contract that
`/approve` matches on. Any change to drafting or publishing starts there.

Deep context: [`.pi/handsoff.md`](.pi/handsoff.md) (layout, flow diagram, gotchas). Dated decisions
and bugs: [`.pi/progress.md`](.pi/progress.md). Meta API references:
[`.pi/skills/meta-guideline/SKILL.md`](.pi/skills/meta-guideline/SKILL.md).

## Commands

- `npm install` — deps (axios, MCP SDK, zod, dotenv, Baileys).
- `npm run mcp` — run the `property-post` MCP server on stdio (normally spawned by pi via `.pi/mcp.json`).
- `/whatsapp connect` in pi — pair the phone (QR); `/whatsapp disconnect` to stop.
- `/approve [facebook|threads]` in the pi TUI, or the same text on WhatsApp — archive the last draft,
  resolve the platform, publish, every step echoed to the chat. No LLM turn. Bare `/approve` on
  WhatsApp replies with the options; in the TUI it opens the dialog.
- Syntax gates: `node --check src/*.js mcp-server/index.js` and
  `node --experimental-strip-types --check .pi/extensions/whatsapp-pi/index.ts .pi/extensions/whatsapp-pi/approve.ts`.

## Where things live

- `src/facebook.js` — Graph API client (Page feed, photo upload, page info).
- `src/threads.js` — Threads client (container → `threads_publish`).
- `src/config.js` — the only place `.env` is read; add new vars here.
- `mcp-server/index.js` — MCP tools (`post_to_facebook`, `upload_photo`, `facebook_page_info`, `post_to_threads`).
- `.pi/extensions/whatsapp-pi/` — WhatsApp transport (Baileys) and the `whatsapp_send` tool.
- `.pi/extensions/whatsapp-pi/approve.ts` — the `/approve` publish flow, registered as both
  the `/approve` slash command and the WhatsApp `/approve` trigger.
- `.pi/skills/` — agent-facing conventions (`property-post`, `meta-guideline`).
- `draft/YYYY-MM-DD/` — archived drafts, gitignored.

## Rules that bite

- `.env` is gitignored and holds **live** Facebook and Threads tokens. Never commit or echo it.
- Never open a second Baileys connection on `.pi/whatsapp_auth/` while pi is running: concurrent
  `saveCreds` truncates `creds.json` and forces a QR re-pair.
- WhatsApp traffic is self-chat only. `whatsapp_send` has no target argument — every send goes to
  your own Note-to-Self chat, so there is no other chat or contact to reach by accident.
- `/approve` accepts only a `whatsapp_send` message starting with `DRAFT` **and** containing
  `<<<END OF DRAFT>>>`; the body between the header line and the marker is what gets published.
- Agent-sent WhatsApp messages are tagged `[AI] ` at send time (`markAgent()` in `index.ts`), so the
  Note-to-Self chat separates your notes from the agent's replies. The session record of a
  `whatsapp_send` call — what `/approve` scans — keeps the untagged text.
- Threads text is capped at 500 characters (Facebook ~2200). `postToThreads` fails loudly on
  longer input instead of truncating, so a Facebook-length draft cannot be cross-posted as-is.
- Threads is a two-step flow on `graph.threads.com` (`threads_basic` + `threads_content_publish`),
  not `graph.facebook.com`. Image posts need a public `image_url`; video needs container-status
  polling and is not implemented.
- Both publishers return `{ success, postId }` or `{ success: false, error }`. Graph API errors
  are objects; `src/graph-error.js` flattens them to `"<message> (code <code>/<subcode>, <type>)"`,
  so `error` is always a readable string (an expired token reads as `code 190/463, OAuthException`).
- `src/config.js` reads `.env` **once per process**. A token refreshed in `.env` only reaches
  `/approve` and the MCP server after pi restarts; check a token with `GET /debug_token`
  (`type`, `is_valid`, `expires_at`) before blaming the code.

## Keeping docs honest

A behaviour change lands with its docs: `README.md`, `.pi/handsoff.md`, the relevant
`.pi/skills/*/SKILL.md`, and a dated entry in `.pi/progress.md` recording the decision and how it
was verified (mock server for API shape, live call for real credentials).
