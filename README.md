# 🏡 Property Post Agent

> **WhatsApp → AI Copywriting → Facebook Page Publishing Automation for Real Estate Agents**

Property Post Agent is an automated social media pipeline designed specifically for real estate professionals. Send a brief property description or listing notes over WhatsApp, and the agent automatically transforms it into engaging, formatted Facebook posts complete with emojis, property highlights, pricing, calls-to-action, and hashtags—then publishes it directly to your Facebook Page feed.

---

## ⚡ Architecture & Workflow

```mermaid
flowchart LR
    A[📱 WhatsApp Message\n/post 3BR condo...] --> B[🤖 Property Post Agent]
    B --> C[✨ AI Engine\nGemini / OpenRouter]
    C -->|Optimized Facebook Copy| B
    B --> D[📘 Meta Graph API\nFacebook Page Feed]
    B -->|Confirmation Status| A
```

---

## 🚀 Key Features

* **Multi-Provider AI Engine**: Switch between **Google Gemini** (via OpenAI compatibility endpoint) and **OpenRouter** directly in `.env`.
* **Real Estate Copywriting Optimization**: Formats raw listing notes into high-converting posts featuring hooks, key specifications, pricing, calls-to-action, emojis, and hashtags.
* **Dual Execution Modes**:
  * **Interactive Terminal CLI (`npm start`)**: Standalone runner with live terminal QR generation and operational commands.
  * **Model Context Protocol Server (`npm run mcp`)**: Full MCP server exposing 9 specialized tools to integrate with OpenCode, Claude Desktop, or AI coding agents.
* **Persistent WhatsApp Session**: Multi-file auth storage (`whatsapp-sessions/`) powered by `@whiskeysockets/baileys` ensures automatic reconnection without rescanning.
* **Flexible Trigger Prefixes**: Recognizes `/post`, `/facebook`, `/fb`, `!post`, and `@post`.
* **Quick CLI Publisher**: Includes standalone testing scripts (`scripts/post.js`, `scripts/gemini.js`) to generate and publish posts directly from the shell.

---

## 📋 Prerequisites

* **Node.js**: `v18.0.0` or higher
* **WhatsApp Account**: Personal or WhatsApp Business on a mobile phone
* **Facebook Page**: Admin access with a Meta Graph API Page Access Token (`pages_manage_posts`, `pages_read_engagement`)
* **AI Provider API Key**:
  * [Google AI Studio (Gemini)](https://aistudio.google.com/) **OR**
  * [OpenRouter](https://openrouter.ai/keys)

---

## 🛠️ Installation & Setup

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/your-username/property-post.git
cd property-post
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env` with your credentials:
```ini
# AI Provider: 'gemini' or 'openrouter'
AI_PROVIDER=gemini

# Google Gemini Configuration
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.8-flash

# OpenRouter Configuration (Alternative)
OPENROUTER_API_KEY=your_openrouter_api_key_here
OPENROUTER_MODEL=openai/gpt-4o-mini

# Meta Facebook Graph API
FACEBOOK_PAGE_ID=your_facebook_page_numeric_id
FACEBOOK_ACCESS_TOKEN=your_facebook_page_access_token
FACEBOOK_GRAPH_URL=https://graph.facebook.com/v21.0

# Environment
NODE_ENV=development
```

---

## 📱 WhatsApp First-Time Setup

> [!IMPORTANT]
> **Complete QR Link in the Terminal First (`npm start`)**
> 
> WhatsApp authentication credentials are saved locally to `whatsapp-sessions/`. Link your WhatsApp device once in the terminal before starting the MCP server or running automated agents:
> 
> 1. Launch the interactive runner:
>    ```bash
>    npm start
>    ```
> 2. Scan the terminal QR code in WhatsApp: **Settings → Linked Devices → Link a Device**.
> 3. Once `✅ WhatsApp connected` appears, type `quit` to exit cleanly.
> 
> Any subsequent launch (`npm start` or `npm run mcp`) will resume this saved session automatically.

> [!WARNING]
> **Single Active Connection Constraint**:
> WhatsApp strictly allows only **one active socket connection** per session. Do not run `npm start` and the MCP agent simultaneously with the same session folder, or WhatsApp will terminate one connection with error `440 Connection Replaced`.

---

## 💻 Usage Modes

### Mode 1: Interactive Terminal Runner
Run the standalone runner daemon:
```bash
npm start
```

Available terminal commands:
* `status` — View current WhatsApp socket connection status.
* `qr` — Re-render the terminal QR code if pairing.
* `help` — Show available commands.
* `quit` — Disconnect cleanly while keeping auth credentials.

**Workflow in Action:**
Send a message to your linked number or trigger chat:
```text
/post Modern 3BR Condominium at KLCC, 1200 sqft, high floor, fully furnished, asking RM850k negotiable
```
1. 🤖 Automatic WhatsApp reply: `Creating your Facebook post...`
2. ✨ AI creates structured, engaging social media copy.
3. 📘 Automatically posts to your Facebook Page feed.
4. ✅ WhatsApp confirmation: `Posted to Facebook! Post ID: <post-id>`

---

### Mode 2: Model Context Protocol (MCP) Server
Run the MCP server to give AI agents (e.g., OpenCode, Claude Desktop) direct programmatic control:
```bash
npm run mcp
```

#### Available MCP Tools:
| MCP Tool | Purpose |
| :--- | :--- |
| `whatsapp_connect` | Connects to WhatsApp; restores saved session or outputs QR code |
| `whatsapp_get_status` | Checks socket connection status, user details, and pairing state |
| `whatsapp_list_messages` | Inspects recent incoming messages with chat filtering |
| `whatsapp_wait_for_message` | Waits for incoming WhatsApp trigger messages with configurable timeout |
| `whatsapp_send_message` | Sends WhatsApp replies and status updates |
| `transform_to_post` | Converts raw property text into formatted Facebook copy using AI |
| `post_to_facebook` | Publishes text and optional image URLs to the Facebook Page |
| `facebook_page_info` | Verifies Facebook Page connection and token validity |
| `process_property_post` | Runs full pipeline: AI copy + Facebook publish + WhatsApp confirmation |

---

### Mode 3: Manual CLI Posting Script
Preview and publish a post directly from the command line without WhatsApp:
```bash
node scripts/post.js "New listing: 2BR condo in Bukit Bintang, 800 sqft, RM650k"
```

Verify your Gemini configuration:
```bash
node scripts/gemini.js
```

---

## 🎯 Trigger Prefixes

The listener detects and processes messages starting with:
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
│   ├── opencode.jsonc        # OpenCode agent & MCP configuration
│   └── skills/
│       ├── property-post/    # Skill instructions & reference examples
│       └── meta-guideline/   # Meta Graph API reference documentation
├── src/
│   ├── index.js              # Standalone terminal runner & CLI
│   ├── config.js             # Configuration loader (Gemini, OpenRouter, FB)
│   ├── ai.js                 # AI copywriting engine
│   ├── facebook.js           # Facebook Graph API client
│   ├── whatsapp.js           # Baileys WhatsApp client & connection manager
│   └── pipeline.js           # End-to-end automation pipeline
├── mcp-server/
│   └── index.js              # Model Context Protocol (MCP) server
└── scripts/
    ├── post.js               # CLI script for one-off manual posts
    └── gemini.js             # Lightweight Gemini API test utility
```

---

## 🔧 Troubleshooting & FAQ

### 1. WhatsApp Connection Issues
* **Error `440 Connection Replaced`**: WhatsApp limits each session to a single active socket. Ensure only one process (`npm start` or the MCP server) runs at a time.
* **Corrupted or Expired Session**: Delete the `whatsapp-sessions/` directory and run `npm start` to generate a fresh QR code:
  ```bash
  rm -rf whatsapp-sessions/
  npm start
  ```
* **Garbled QR Code**: Expand your terminal window width or ensure your terminal emulator supports UTF-8 characters.

### 2. Facebook Graph API & Token Issues
* **OAuthException: Error validating access token (Code 190)**: The Facebook Page Access Token has expired. Generate a long-lived page token via [Meta Graph API Explorer](https://developers.facebook.com/tools/explorer/) and update `FACEBOOK_ACCESS_TOKEN` in `.env`.
* **Insufficient Permissions (#200)**: Verify your Page Access Token includes `pages_manage_posts` and `pages_read_engagement` permissions.
* **Invalid Page ID**: Ensure `FACEBOOK_PAGE_ID` is the numeric page ID (found in Page Transparency settings), not a personal user ID or custom vanity username.

### 3. AI Generation Failures
* **Gemini `403 Forbidden` / Quota Exceeded**: Verify your Google AI Studio API key in `.env` is valid and quota is available. Test it via `node scripts/gemini.js`.
* **Switching AI Providers**: Toggle between `AI_PROVIDER=gemini` and `AI_PROVIDER=openrouter` in `.env` without modifying application code.

---

## 🔒 Security Best Practices

* **Never commit `.env` or `whatsapp-sessions/`**: These contain private API keys and WhatsApp cryptographic pairing data. Both are ignored in `.gitignore`.
* **Minimal Token Privileges**: Grant Facebook tokens only the minimum required permissions (`pages_manage_posts`, `pages_read_engagement`).
* **Session Reset**: Delete `whatsapp-sessions/` at any time to sever linked device access.

---

## 📄 License

ISC License

---

## 🙏 Acknowledgments

Built with [Baileys](https://github.com/whiskeysockets/Baileys) for WhatsApp Web protocol connectivity.
