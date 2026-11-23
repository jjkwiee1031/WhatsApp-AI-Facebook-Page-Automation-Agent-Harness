# Property Post Agent

> WhatsApp → LLM copywriting → Facebook Page publishing pipeline for real estate agents.

## Summary

An event-driven automation pipeline: it listens for WhatsApp messages, uses an LLM to turn raw property notes into formatted Facebook posts, and publishes them to a Facebook Page via the Meta Graph API. An MCP server also exposes the whole pipeline as tools for AI agents.

I designed and implemented the entire system end-to-end: the WhatsApp transport layer (Baileys), the LLM integration, the Facebook Graph API client, the orchestration pipeline, and the MCP tool server.

AI models / APIs: Google Gemini (via the OpenAI-compatible endpoint in `generativelanguage.googleapis.com`), with a switchable OpenRouter fallback (`openai/gpt-4o-mini`); Meta Graph API v21.0 for publishing.

---

## Overview

Real estate agents already describe listings to clients over WhatsApp. This project turns that habit into a publishing workflow: send a message like

```
/post Modern 3BR condo at KLCC, 1200 sqft, fully furnished, asking RM850k
```

and the agent replies in-chat, generates a structured Facebook post (hook → property details → call to action → hashtags), publishes it to the connected Facebook Page, and reports the post ID back over WhatsApp.

From an AI engineering perspective, the interesting parts are:

- **LLM as a text-transformation service** — a domain-tuned system prompt with Facebook-specific constraints (2200-char limit, hashtag policy, structure) rather than a chatbot.
- **Provider abstraction** — one OpenAI SDK client, two providers (Gemini, OpenRouter), switched by environment variable with a sensible key-based fallback chain.
- **MCP server** — the same pipeline is exposed as 9 MCP tools, so AI agents (OpenCode, Claude Desktop) can drive WhatsApp status, message inspection, transformation, and publishing programmatically.
- **Unattended transport** — Baileys session persistence with exponential-backoff reconnection, so the pipeline survives restarts without rescanning QR codes.

## Key Features

- WhatsApp trigger messages (`/post`, `/facebook`, `/fb`, `!post`, `@post`) extracted and routed through the pipeline
- LLM copywriting with a real-estate-specific system prompt (structure, tone, emoji/hashtag policy, Facebook length limit)
- Facebook Page publishing via Graph API `/feed` endpoint, with optional image URL support (`/photos` upload also implemented)
- WhatsApp replies at each stage: acknowledgment → preview → post ID / failure reason
- Persistent multi-file WhatsApp auth (`whatsapp-sessions/`) with auto-reconnect and configurable backoff
- In-memory per-chat message cache (bounded, 500 messages) for inspection
- MCP server exposing 9 tools: `whatsapp_connect`, `whatsapp_get_status`, `whatsapp_list_messages`, `whatsapp_wait_for_message`, `whatsapp_send_message`, `transform_to_post`, `post_to_facebook`, `facebook_page_info`, `process_property_post`
- Provider switching (`gemini` ↔ `openrouter`) purely via `.env`

## Architecture

```mermaid
flowchart LR
    A["WhatsApp\n(mobile device)"] <-->|"Baileys socket\n(multi-file auth state)"| B["WhatsAppService\n(EventEmitter)"]
    B -->|"trigger message"| C["Pipeline\n(pipeline.js)"]
    C -->|"listing text"| D["AI Layer\n(ai.js)\nOpenAI SDK → Gemini / OpenRouter"]
    D -->|"formatted post"| C
    C -->|"message"| E["Facebook Client\n(facebook.js)\nGraph API /feed"]
    E -->|"post ID / error"| C
    C -->|"status updates"| B
    F["MCP Server\n(mcp-server/index.js)"] --> B
    F --> D
    F --> E
    G["config.js\n(.env loader + validation)"] -.-> C
    G -.-> D
    G -.-> E
```

Components:

- **`src/whatsapp.js`** — `WhatsAppService`, an `EventEmitter` wrapping Baileys. Handles QR pairing, session persistence (`useMultiFileAuthState`), reconnection with exponential backoff (1.5s → 30s), disconnect-reason classification, and a bounded in-memory message cache. Deliberately free of MCP registration so both the CLI and MCP server reuse it.
- **`src/ai.js`** — LLM calls through the OpenAI SDK against a configurable `baseURL`. Two functions: post transformation (temperature 0.7, max 1500 tokens) and an optional property-photo image-prompt generator.
- **`src/facebook.js`** — thin Axios client over Graph API: `postToPageFeed`, `uploadPhoto`, `getPageInfo`, each returning structured `{ success, postId | error }` results.
- **`src/pipeline.js`** — orchestration: prefix extraction → acknowledgment → AI transform → optional publish → WhatsApp confirmation. `autoPublish: false` gives preview-only mode.
- **`src/config.js`** — centralized `.env` loading with provider resolution, key/model fallback chains, and startup validation of required variables.
- **`mcp-server/index.js`** — MCP server (`@modelcontextprotocol/sdk`) registering the 9 tools over the same services.
- **No database** — state is the Baileys multi-file auth store on disk plus an in-memory message cache. This is honest single-user tooling, not a multi-tenant service.

## Technology Stack

| Category | Technology |
|---|---|
| Language | JavaScript (Node.js ≥ 18, ES modules) |
| AI models | Google Gemini (default `gemini-3.8-flash`), OpenRouter (`openai/gpt-4o-mini`) |
| AI integration | `openai` SDK against OpenAI-compatible endpoints |
| Agent protocol | Model Context Protocol (`@modelcontextprotocol/sdk`) |
| Messaging | `@whiskeysockets/baileys` (WhatsApp Web protocol), `qrcode-terminal` |
| Backend / HTTP | Axios (Graph API), Node `EventEmitter` |
| Logging | `pino` + `pino-pretty` |
| External APIs | Meta Graph API v21.0, Google Generative Language API, OpenRouter API |
| Storage | Filesystem (Baileys multi-file auth state); no database |

## How It Works

1. **Startup** — `src/index.js` validates config, optionally verifies the Facebook Page token, then starts `WhatsAppService`. First run prints a terminal QR code; later runs resume the saved session.
2. **Trigger detection** — incoming WhatsApp messages are emitted as `message` events; the pipeline checks for a trigger prefix and strips it.
3. **Acknowledgment** — the agent immediately replies `🤖 Creating your Facebook post...`.
4. **LLM transformation** — the listing text is sent with the real-estate system prompt through the OpenAI SDK to the configured provider; the response is the post body only.
5. **Preview** — the generated post is sent back over WhatsApp as a preview.
6. **Publishing** — `postToFacebook` posts to `{GRAPH_URL}/{PAGE_ID}/feed`. Success/failure is returned as a structured result.
7. **Confirmation** — WhatsApp receives `✅ Posted to Facebook! Post ID: <id>` or the failure reason.

MCP mode runs the same services behind tool calls instead of the CLI event loop, so an AI agent can call `process_property_post` directly. Note: WhatsApp allows only one active socket per session — run `npm start` *or* the MCP server, not both.

## Screenshots / Demonstration

Screenshots not yet captured. Planned: terminal QR pairing, WhatsApp preview → confirmation exchange, and the resulting Facebook post. Placeholders intentionally left empty rather than fabricated.

## Setup and Usage

### 1. Install

```bash
npm install
```

### 2. Configure

```bash
cp .env.example .env
```

```ini
# AI provider: 'gemini' or 'openrouter'
AI_PROVIDER=gemini

# Gemini (OpenAI-compatible endpoint)
GEMINI_API_KEY=...            # from https://aistudio.google.com/
GEMINI_MODEL=gemini-3.8-flash

# OpenRouter alternative
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=openai/gpt-4o-mini

# Facebook Page
FACEBOOK_PAGE_ID=<numeric page id>
FACEBOOK_ACCESS_TOKEN=<page token with pages_manage_posts, pages_read_engagement>
FACEBOOK_GRAPH_URL=https://graph.facebook.com/v21.0

# Optional
WHATSAPP_SESSION=default
BAILEYS_LOG_LEVEL=silent
NODE_ENV=development
```

### 3. Pair WhatsApp (once)

```bash
npm start          # scan the terminal QR: Settings → Linked Devices → Link a Device
```

The session persists in `whatsapp-sessions/<name>/`; delete that directory to reset.

### 4. Run

```bash
npm start          # interactive runner (status / qr / help / quit)
npm run mcp        # MCP server for AI agents
npm run dev        # watch mode

# Manual one-off post without WhatsApp
node scripts/post.js "2BR condo in Bukit Bintang, 800 sqft, RM650k"
node scripts/gemini.js   # verify AI provider config
```

### Facebook token notes

Use a **Page** access token (not a user token) with `pages_manage_posts` and `pages_read_engagement`. Error code 190 means an expired token; error #200 means missing permissions.

## Engineering Decisions

- **OpenAI SDK as a universal LLM client.** Gemini exposes an OpenAI-compatible endpoint, so one client and one message schema cover both providers. Switching providers is a config change, not a code change — and `config.js` resolves a key from either provider as a fallback.
- **EventEmitter transport layer, no framework.** Baileys is wrapped in a plain `EventEmitter` with named events (`qr`, `ready`, `message`, `error`). Both the CLI and the MCP server subscribe to the same interface, keeping transport and orchestration decoupled.
- **Structured results instead of exceptions across service boundaries.** Facebook calls return `{ success, postId | error }`; the pipeline decides how to surface failures to the user over WhatsApp.
- **Bounded in-memory message cache.** Recent messages are cached per-JID with a 500-message cap — enough for inspection tools without taking on a history-store dependency or a database.
- **Reconnection with classified disconnect reasons.** Baileys `DisconnectReason` codes drive restart-vs-stop decisions, with exponential backoff (1.5s → 30s) and a manual-stop flag to prevent reconnect loops after intentional shutdown.
- **MCP as a second front-end, not a rewrite.** The MCP server registers tools that delegate to the same `WhatsAppService` / AI / Facebook modules, so agent-driven and human-driven usage share one code path.

## Known Limitations

- Single-user, single-session design (WhatsApp one-socket constraint); not built for concurrent tenants.
- No persistence beyond the auth store — message history and post logs are not stored.
- Text-only posts in the main pipeline; image posting exists in `facebook.js` but isn't wired into the WhatsApp flow yet.
- LLM output isn't validated before publishing (length/format are enforced by prompt only).
