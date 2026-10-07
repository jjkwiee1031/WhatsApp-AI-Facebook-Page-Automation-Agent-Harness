---
name: property-post
description: WhatsApp → AI → Facebook property posts for real estate agents. Connect to WhatsApp, transform messages into professional Facebook posts, and post to property agent pages.
---

# Property Post Agent

This skill helps you create professional Facebook posts for real estate property agents by transforming WhatsApp messages using AI and automatically posting them to your Facebook Page.

## When to Use This Skill

Use this skill when you want to:
- Transform property inquiries or listing details from WhatsApp into engaging Facebook posts
- Automate social media posting for your real estate business
- Create professional property listings with proper formatting, emojis, and hashtags
- Connect your WhatsApp to your Facebook Page for seamless content flow

## What This Skill Provides

This skill exposes MCP tools that opencode can use to handle the WhatsApp → AI → Facebook pipeline:

### Available Tools

1. **`whatsapp_connect`** - Connect to WhatsApp via QR code scan or restore session
2. **`whatsapp_get_status`** - Check connection status and user details
3. **`whatsapp_list_messages`** - List recent WhatsApp messages from memory cache
4. **`whatsapp_wait_for_message`** - Wait for incoming WhatsApp messages (e.g. `/post ...`) with timeout
5. **`whatsapp_send_message`** - Send replies or confirmations directly to WhatsApp chats
6. **`transform_to_post`** - Transform a WhatsApp message into professional Facebook real estate post text
7. **`post_to_facebook`** - Post text and optional photo to the property agent Facebook Page
8. **`facebook_page_info`** - Verify Facebook Page connection and return page info
9. **`process_property_post`** - Complete end-to-end automation pipeline in a single step

## Setup Flow

### 1. Environment Configuration

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Edit `.env` with:
- `OPENROUTER_API_KEY` - Get from https://openrouter.ai/keys
- `FACEBOOK_PAGE_ID` - Your Facebook Page ID
- `FACEBOOK_ACCESS_TOKEN` - Facebook Graph API token with pages_manage_posts permission
- `WHATSAPP_SESSION` - Session name (default: property-session)

### 2. Install Dependencies

```bash
npm install
```

### 3. Start the MCP Server

```bash
npm run mcp
```

(Or add this to your opencode config for automatic startup)

## How to Use the Tools

### Example Workflow

1. **Connect WhatsApp**:
   ```javascript
   await tools.whatsapp_connect({})
   ```

   → If QR is required and you are pi agent, execute this for user to scan the qr 
   ```javascript
   try {
   const result = await tools.mcp__property_post__whatsapp_connect({});
   const qrText = result.content[0].text;
   const qrData = JSON.parse(qrText);

   if (qrData.qrAscii) {
     console.log("\n" + "=".repeat(60));
     console.log("  WHATSAPP QR CODE - SCAN WITH YOUR PHONE");
     console.log("=".repeat(60));
     console.log(qrData.qrAscii);
     console.log("=".repeat(60));
     console.log("Instructions:");
     console.log("  1. Open WhatsApp on your phone");
     console.log("  2. Go to Linked devices → Link a device");
     console.log("  3. Scan the QR code above");
     console.log("  4. Wait for connection confirmation");
     console.log("=".repeat(60) + "\n");
   }
   } catch (err) {
      console.log("Error:", err.message);
   }
   ```

2. **Transform a message**:
   ```javascript
   const post = await tools.transform_to_post({
     message: "Client inquiry: 3BR house in KLCC, 2800 sqft, near LRT, asking RM1.2M",
     authorName: "WhatsApp Client"
   })
   ```
   → Returns: Professional Facebook post with emojis and hashtags

3. **Post to Facebook**:
   ```javascript
   const result = await tools.post_to_facebook({
     message: post
   })
   ```
   → Returns: Facebook post ID if successful

4. **Send Confirmation back to WhatsApp**:
   ```javascript
   await tools.whatsapp_send_message({
     jid: "60123456789@s.whatsapp.net",
     text: `✅ Posted to Facebook! Post ID: ${result.postId}`
   })
   ```

5. **Wait for Next Message**:
   ```javascript
   const incoming = await tools.whatsapp_wait_for_message({
     timeoutSeconds: 60,
     triggerOnly: true
   })
   ```

### Direct Usage Examples

**As opencode, you can say:**
- "Connect to WhatsApp and report status"
- "Wait for incoming property post messages from WhatsApp"
- "Transform this message into a Facebook post: [message]"
- "Post this to my Facebook Page: [text]"
- "Run the property post pipeline on incoming WhatsApp messages"
- "Check my Facebook Page connection"

## MCP Server Details

The skill automatically starts an MCP server that exposes these tools. Opencode can call them directly when this skill is active.

**Server command**: `node ./mcp-server/index.js`

## Requirements

- Node.js >=18.0.0
- WhatsApp smartphone (personal or business)
- Facebook Page for your real estate business
- OpenRouter API key (free tier available)

## Example Transformations

**Input**: "New listing: 2BR condo in Bukit Bintang, 800 sqft, fully furnished, RM650k"
**Output**: 
```
🏢 JUST LISTED: Stylish 2BR Condo in Bukit Bintang!

📍 Prime Location: Walking distance to Pavilion KL & Monorail
📐 Spacious 800 sqft layout
🛋️ Fully furnished & move-in ready
💰 Asking Price: RM650,000 (negotiable)

✨ Features:
• Modern kitchen with appliances
• Building gym & pool
• 24/7 security
• Covered parking

📞 Contact us for private viewing!
#PropertyForSale #KLCCRealEstate #CondoForSale #JustListed #DreamHome #BukitBintang
```

## Troubleshooting

- **QR code not showing**: Ensure WhatsApp is installed on your phone
- **Facebook post fails**: Check your Page ID and token permissions
- **Transformation errors**: Verify your OpenRouter API key has credits
- **Connection issues**: Delete `.whatsapp-sessions` folder and reconnect

## Security Notes

- Keep your `.env` file private - it contains API keys
- The Facebook token should have only necessary permissions
- WhatsApp sessions are stored locally in `.whatsapp-sessions/`

---

*Ready to transform your property WhatsApp chats into professional Facebook posts!*