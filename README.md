# 🏡 Property Post Agent

> **WhatsApp → AI → Facebook Page Automation Agent Harness for Real Estate Agents**

Property Post Agent automates social media workflows for real estate professionals. It captures property descriptions and listing updates sent via WhatsApp, transforms them using AI (Google Gemini or OpenRouter) into compelling, structured Facebook posts with emojis and hashtags, and publishes them directly to your Facebook Page feed.

---

## ⚡ Architecture & Workflow

```mermaid
flowchart LR
    A[📱 WhatsApp Message\n/post 3BR condo...] --> B[🤖 Property Post Agent]
    B --> C[✨ AI Engine\nGemini / OpenRouter]
    C -->|Structured Post Text| B
    B --> D[📘 Meta Graph API\nFacebook Page Feed]
    B -->|Confirmation Reply| A
```

---

## 🚀 Key Features

* **Multi-Provider AI Support**: Seamlessly switch between **Google Gemini** (via OpenAI compatibility endpoint) and **OpenRouter** directly from `.env`.
* **Smart Real Estate Copywriting**: Generates listings structured with hooks, specifications, pricing, calls-to-action, emojis, and hashtags.
* **Dual Execution Modes**:
  * **Interactive Terminal CLI (`npm start`)**: Standalone runner with live QR generation and terminal commands.
  * **MCP Agent Harness (`npm run mcp`)**: Full Model Context Protocol (MCP) server providing 9 specialized tools for OpenCode or other AI coding agents.
* **Persistent Authentication**: File-based multi-file auth for WhatsApp (`@whiskeysockets/baileys`) with automatic session resumption.
* **Custom Trigger Prefixes**: Trigger automated posts using `/post`, `/facebook`, `/fb`, `!post`, or `@post`.

---

## 📋 Prerequisites

* **Node.js**: `v18.0.0` or higher
* **WhatsApp Account**: Personal or WhatsApp Business on a smartphone
* **Facebook Page**: Admin access with a Meta Graph API Page Access Token (`pages_manage_posts`, `pages_read_engagement`)
* **AI Provider API Key**:
  * [Google AI Studio (Gemini)](https://aistudio.google.com/) **OR**
  * [OpenRouter](https://openrouter.ai/keys)

---

## 🛠️ Installation & Setup

### 1. Clone the Repository
```bash
git clone https://github.com/your-username/property-post.git
cd property-post
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env` and fill in your credentials:

```ini
# AI Provider: 'gemini' or 'openrouter'
AI_PROVIDER=gemini

# Gemini Configuration (Google AI Studio)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.8-flash

# OpenRouter Configuration (Alternative)
OPENROUTER_API_KEY=your_openrouter_api_key_here
OPENROUTER_MODEL=openai/gpt-4o-mini

# Facebook Graph API
FACEBOOK_PAGE_ID=your_facebook_page_id
FACEBOOK_ACCESS_TOKEN=your_facebook_page_access_token
FACEBOOK_GRAPH_URL=https://graph.facebook.com/v21.0


# Environment
NODE_ENV=development
```

---

## 📱 Recommended: First-Time WhatsApp Login

> [!IMPORTANT]
> **Login via Terminal First (`npm start`) Before Using the AI Agent Harness**
>
> We strongly recommend completing the initial WhatsApp QR code linking using the terminal runner **before** starting the MCP agent harness:
>
> 1. Run the terminal app:
>    ```bash
>    npm start
>    ```
> 2. A terminal QR code will appear.
> 3. Open WhatsApp on your phone: **Settings → Linked Devices → Link a Device**.
> 4. Point your camera at the terminal QR code to link.
> 5. You will see `✅ WhatsApp connected: <your-phone-number>`.
> 6. Type `quit` to exit cleanly.
>
> **Why?** Once linked, your credentials are saved to disk (`whatsapp-sessions/`). When you subsequently launch your AI agent harness (e.g. via OpenCode or MCP), it will detect your saved session and connect automatically without prompting for a QR code.

> [!WARNING]
> **Single Active Connection Constraint**:
> WhatsApp strictly allows only **one active WebSocket connection** per session. Avoid running `npm start` in your terminal and the OpenCode MCP agent at the same time on the same session, or WhatsApp will terminate one connection with `440 Connection Replaced`.

---

## 💻 Usage

### Mode 1: Interactive Terminal Runner

Start the standalone daemon:
```bash
npm start
```

Available terminal commands while running:
* `status` — View connection and session status.
* `qr` — Re-render the QR code if pairing.
* `help` — Show command help.
* `quit` — Disconnect and shutdown cleanly (session preserved).

Once running, send a message to yourself (or trigger chat) on WhatsApp:
```text
/post Modern 3BR Condominium at KLCC, 1200 sqft, high floor, fully furnished, asking RM850k negotiable
```
The daemon will:
1. Reply on WhatsApp: `🤖 Creating your Facebook post...`
2. Generate professional copy with Gemini or OpenRouter.
3. Post directly to your Facebook Page feed.
4. Reply on WhatsApp: `✅ Posted to Facebook! Post ID: <post-id>`

---

### Mode 2: AI Agent / OpenCode MCP Server

Start the MCP server manually (or allow OpenCode to manage it):
```bash
npm run mcp
```

Configured in [`.opencode/opencode.jsonc`](file:///.opencode/opencode.jsonc) with the following tools:

| MCP Tool | Purpose |
| :--- | :--- |
| `whatsapp_connect` | Connects to WhatsApp; restores saved session or outputs QR code |
| `whatsapp_get_status` | Checks connection status, user details, and QR readiness |
| `whatsapp_list_messages` | Lists recent messages with chat filtering and trigger matching |
| `whatsapp_wait_for_message`| **Waits for incoming WhatsApp messages** (supports `/post` filter and configurable timeout) |
| `whatsapp_send_message` | Sends WhatsApp messages and status replies |
| `transform_to_post` | Transforms raw property text into formatted Facebook copy using AI |
| `post_to_facebook` | Publishes text and optional image URLs to the Facebook Page |
| `facebook_page_info` | Verifies Facebook Page connection and token validity |
| `process_property_post` | End-to-end automation: AI copy + Facebook publish + WhatsApp reply |

#### Example Agent Commands:
* *"Check my WhatsApp connection status."*
* *"Wait for incoming property post messages from WhatsApp."*
* *"Transform this WhatsApp message into a Facebook post."*
* *"Run the property post pipeline on incoming messages."*

---

### Mode 3: Quick CLI Posting Script

Transform and post a listing directly from your shell with a preview and interactive confirmation:
```bash
node scripts/post.js "New listing: 2BR condo in Bukit Bintang, 800 sqft, RM650k"
```

---

## 🎯 Supported Trigger Prefixes

The runner and agent detect any of the following prefixes:
* `/post <listing details>`
* `/facebook <listing details>`
* `/fb <listing details>`
* `!post <listing details>`
* `@post <listing details>`

---

## 📁 Project Structure

```text
property-post/
├── .env.example              # Environment variables template
├── .gitignore                # Protects secrets & sessions from git
├── package.json              # Dependencies and run scripts
├── AGENTS.md                 # Agent instructions and system overview
├── .opencode/
│   ├── opencode.jsonc        # OpenCode agent & MCP server configuration
│   └── skills/
│       ├── property-post/    # Skill instructions & reference examples
│       └── meta-guideline/   # Meta Graph API reference documentation
├── src/
│   ├── index.js              # Standalone terminal runner & CLI
│   ├── config.js             # Unified config loader (Gemini, OpenRouter, FB)
│   ├── ai.js                 # AI copywriting engine
│   ├── facebook.js           # Facebook Graph API client
│   ├── whatsapp.js           # Baileys WhatsApp client & connection manager
│   └── pipeline.js           # Shared end-to-end automation pipeline
├── mcp-server/
│   └── index.js              # Model Context Protocol (MCP) server
└── scripts/
    ├── post.js               # CLI script for one-off manual posts
    └── gemini.js             # Lightweight Gemini API test utility
```

---

## 🔒 Security Best Practices

* **Never commit `.env` or `whatsapp-sessions/`**: These folders contain access tokens, API keys, and device pairing keys. They are ignored by default in `.gitignore`.
* **Token Scopes**: Use a Facebook Page Access Token with only the minimum required permissions (`pages_manage_posts`, `pages_read_engagement`).
* **Session Persistence**: To completely reset your WhatsApp connection, remove `whatsapp-sessions/` and run `npm start` again.

---

## 📄 License

ISC License

---

## 🙏 Acknowledgments

This project uses [Baileys](https://github.com/whiskeysockets/Baileys) for WhatsApp connection and authentication.
