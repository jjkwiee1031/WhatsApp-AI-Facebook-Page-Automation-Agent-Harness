import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import qrcode from "qrcode-terminal";

import config from "../src/config.js";
import whatsapp from "../src/whatsapp.js";
import { transformToFacebookPost, generateImagePrompt } from "../src/ai.js";
import { postToFacebook, uploadPhoto, getPageInfo } from "../src/facebook.js";
import {
  TRIGGER_PREFIXES,
  isTriggerMessage,
  extractContent,
  processPropertyPost,
  sendReply,
} from "../src/pipeline.js";

if (!config.isValid()) {
  console.error(
    "Missing required env vars. Check your .env file."
  );
  process.exit(1);
}

const server = new McpServer({
  name: "property-post",
  version: "1.0.0",
});

// Track messages that have already been retrieved/processed
const seenMessageIds = new Set();

// Helper to ensure WhatsApp is connected if a saved session exists
async function ensureConnected() {
  if (whatsapp.status === "connected") {
    return whatsapp.getStatus();
  }
  if (whatsapp.hasSession()) {
    console.error("[MCP] Saved session detected. Auto-connecting to WhatsApp...");
    try {
      return await whatsapp.connect(10000);
    } catch (err) {
      console.error("[MCP] Auto-connect attempt failed:", err.message);
    }
  }
  return whatsapp.getStatus();
}

// Auto-connect on server boot if saved session is present
if (whatsapp.hasSession()) {
  console.error(
    `[MCP] Saved WhatsApp session found (${whatsapp.authDir}). Connecting in background...`
  );
  whatsapp.connect(12000).catch((err) => {
    console.error("[MCP] Initial background connection failed:", err.message);
  });
}

// Register background listener to log incoming messages to stderr (never stdout in MCP stdio!)
whatsapp.on("message", (msg) => {
  const isTrig = isTriggerMessage(msg);
  console.error(
    `[WhatsApp] Message from ${msg.pushName || "Unknown"} (${msg.jid}): ${
      msg.text?.slice(0, 60) || ""
    }${isTrig ? " [TRIGGER]" : ""}`
  );
});

whatsapp.on("error", (err) => {
  console.error("[WhatsApp error]", err?.message ?? err);
});

// -------------------------------------------------------------
// TOOL: whatsapp_connect
// -------------------------------------------------------------
server.tool(
  "whatsapp_connect",
  "Connect to WhatsApp. If session exists, connects automatically. If QR code is needed, returns QR code string and ASCII art for scanning.",
  {},
  async () => {
    try {
      if (whatsapp.status === "connected") {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  status: "connected",
                  user: whatsapp.user,
                  message: "WhatsApp is already connected.",
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const result = await whatsapp.connect(15000);
      let asciiQr = "";
      if (result.hasQr && whatsapp.getQRCode()) {
        try {
          qrcode.generate(whatsapp.getQRCode(), { small: true }, (ascii) => {
            asciiQr = ascii;
          });
        } catch {
          asciiQr = whatsapp.getQRCode();
        }
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ...result,
                ...(asciiQr
                  ? {
                      qrAscii: asciiQr,
                      instruction:
                        "Scan this QR code in WhatsApp on your phone (Linked devices -> Link a device).",
                    }
                  : {}),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          { type: "text", text: `❌ WhatsApp connect failed: ${error.message}` },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: whatsapp_get_status
// -------------------------------------------------------------
server.tool(
  "whatsapp_get_status",
  "Get the current connection status of WhatsApp client. Reconnects automatically if saved session exists.",
  {},
  async () => {
    await ensureConnected();
    const status = whatsapp.getStatus();
    return {
      content: [{ type: "text", text: JSON.stringify(status, null, 2) }],
    };
  }
);

// -------------------------------------------------------------
// TOOL: whatsapp_list_messages
// -------------------------------------------------------------
server.tool(
  "whatsapp_list_messages",
  "List recent messages from WhatsApp chat history memory cache.",
  {
    jid: z
      .string()
      .optional()
      .describe("WhatsApp JID to filter by. Omit to view across all chats."),
    limit: z
      .number()
      .optional()
      .default(20)
      .describe("Max number of recent messages to return (default: 20)"),
    triggersOnly: z
      .boolean()
      .optional()
      .default(false)
      .describe("If true, only return messages starting with trigger prefixes like /post"),
  },
  async ({ jid, limit, triggersOnly }) => {
    try {
      await ensureConnected();
      const messages = whatsapp.getRecentMessages(jid, limit * 2);
      const filtered = messages
        .filter((msg) => (triggersOnly ? isTriggerMessage(msg) : true))
        .slice(-limit)
        .map((msg) => ({
          id: msg.id,
          jid: msg.jid,
          pushName: msg.pushName,
          fromMe: msg.fromMe,
          text: msg.text,
          isTrigger: isTriggerMessage(msg),
          content: extractContent(msg.text),
          timestamp: new Date(msg.timestamp).toISOString(),
        }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                count: filtered.length,
                messages: filtered,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `❌ Failed to list messages: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: whatsapp_wait_for_message
// -------------------------------------------------------------
server.tool(
  "whatsapp_wait_for_message",
  "Wait for an incoming WhatsApp message (e.g. /post ...). Useful for agent polling/looping.",
  {
    timeoutSeconds: z
      .number()
      .optional()
      .default(60)
      .describe("Seconds to wait before returning if no message received (max: 300)"),
    triggerOnly: z
      .boolean()
      .optional()
      .default(true)
      .describe("If true, only waits for messages starting with /post, /facebook, etc."),
    jid: z
      .string()
      .optional()
      .describe("Specific JID to wait on. If omitted, waits for message in any chat."),
  },
  async ({ timeoutSeconds, triggerOnly, jid }) => {
    await ensureConnected();
    const timeout = Math.min(Math.max(timeoutSeconds || 60, 5), 300);

    // 1. Check existing unhandled messages in recent cache first
    const cached = whatsapp.getRecentMessages(jid, 50);
    for (const msg of cached) {
      const msgKey = msg.id || `${msg.jid}-${msg.timestamp}`;
      if (!seenMessageIds.has(msgKey)) {
        if (triggerOnly && !isTriggerMessage(msg)) {
          continue;
        }
        seenMessageIds.add(msgKey);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  found: true,
                  source: "cache",
                  message: {
                    id: msg.id,
                    jid: msg.jid,
                    pushName: msg.pushName,
                    fromMe: msg.fromMe,
                    text: msg.text,
                    content: extractContent(msg.text),
                    timestamp: new Date(msg.timestamp).toISOString(),
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      }
    }

    // 2. Wait for next incoming message event
    const waitResult = await new Promise((resolve) => {
      let timer = null;

      const onMsg = (msg) => {
        const msgKey = msg.id || `${msg.jid}-${msg.timestamp}`;
        if (seenMessageIds.has(msgKey)) return;
        if (jid && msg.jid !== jid) return;
        if (triggerOnly && !isTriggerMessage(msg)) return;

        seenMessageIds.add(msgKey);
        cleanup();
        resolve({
          found: true,
          source: "live",
          message: {
            id: msg.id,
            jid: msg.jid,
            pushName: msg.pushName,
            fromMe: msg.fromMe,
            text: msg.text,
            content: extractContent(msg.text),
            timestamp: new Date(msg.timestamp).toISOString(),
          },
        });
      };

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        whatsapp.off("message", onMsg);
      };

      timer = setTimeout(() => {
        cleanup();
        resolve({
          found: false,
          message: `No new ${triggerOnly ? "trigger " : ""}message received within ${timeout}s.`,
        });
      }, timeout * 1000);

      whatsapp.on("message", onMsg);
    });

    return {
      content: [{ type: "text", text: JSON.stringify(waitResult, null, 2) }],
    };
  }
);

// -------------------------------------------------------------
// TOOL: whatsapp_send_message
// -------------------------------------------------------------
server.tool(
  "whatsapp_send_message",
  "Send a message or reply to a WhatsApp chat JID.",
  {
    jid: z.string().describe("Target WhatsApp chat JID (e.g. 123456789@s.whatsapp.net)"),
    text: z.string().describe("Text content to send"),
  },
  async ({ jid, text }) => {
    try {
      await ensureConnected();
      const res = await sendReply(jid, text);
      if (res?.success) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  success: true,
                  jid: res.jid,
                  id: res.id,
                },
                null,
                2
              ),
            },
          ],
        };
      } else {
        return {
          content: [
            {
              type: "text",
              text: `❌ Could not send WhatsApp message. Check connection status.`,
            },
          ],
          isError: true,
        };
      }
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `❌ WhatsApp send failed: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: transform_to_post
// -------------------------------------------------------------
server.tool(
  "transform_to_post",
  "Transform a WhatsApp message or listing description into a professional Facebook real estate post text.",
  {
    message: z.string().describe("The WhatsApp message or listing details to transform"),
    authorName: z.string().optional().describe("Sender name (optional)"),
  },
  async ({ message, authorName }) => {
    try {
      const post = await transformToFacebookPost(message, authorName || "Client");
      return {
        content: [{ type: "text", text: post }],
      };
    } catch (error) {
      return {
        content: [
          { type: "text", text: `❌ Transformation failed: ${error.message}` },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: post_to_facebook
// -------------------------------------------------------------
server.tool(
  "post_to_facebook",
  "Publish text post to the Facebook Page feed.",
  {
    message: z.string().describe("Facebook post text to publish"),
    imageUrl: z.string().optional().describe("Optional image URL to attach"),
  },
  async ({ message, imageUrl }) => {
    try {
      const result = await postToFacebook(message, imageUrl);
      if (result.success) {
        return {
          content: [
            {
              type: "text",
              text: `✅ Posted to Facebook Page! Post ID: ${result.postId}`,
            },
          ],
        };
      } else {
        return {
          content: [{ type: "text", text: `❌ Post failed: ${result.error}` }],
          isError: true,
        };
      }
    } catch (error) {
      return {
        content: [
          { type: "text", text: `❌ Facebook post failed: ${error.message}` },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: facebook_page_info
// -------------------------------------------------------------
server.tool(
  "facebook_page_info",
  "Verify Facebook Page connection and return page info.",
  {},
  async () => {
    try {
      const info = await getPageInfo();
      if (info) {
        return {
          content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
        };
      } else {
        return {
          content: [
            {
              type: "text",
              text: "❌ Could not verify Facebook Page. Check your token and Page ID settings.",
            },
          ],
          isError: true,
        };
      }
    } catch (error) {
      return {
        content: [
          { type: "text", text: `❌ Failed to fetch info: ${error.message}` },
        ],
        isError: true,
      };
    }
  }
);

// -------------------------------------------------------------
// TOOL: process_property_post
// -------------------------------------------------------------
server.tool(
  "process_property_post",
  "End-to-end Property Post automation: transforms message with AI, optionally publishes to Facebook, and notifies WhatsApp chat.",
  {
    messageText: z.string().describe("Raw message text (can include /post prefix)"),
    jid: z
      .string()
      .optional()
      .describe("WhatsApp JID to send progress updates and confirmation to"),
    authorName: z.string().optional().describe("Author or sender name"),
    autoPublish: z
      .boolean()
      .optional()
      .default(true)
      .describe("Whether to immediately publish to Facebook Page (default: true)"),
  },
  async ({ messageText, jid, authorName, autoPublish }) => {
    try {
      if (jid) {
        await ensureConnected();
      }
      const result = await processPropertyPost({
        messageText,
        jid,
        authorName: authorName || "Client",
        autoPublish,
      });

      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `❌ Pipeline execution failed: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// Connect stdio transport
const transport = new StdioServerTransport();
await server.connect(transport);

console.error("property-post MCP server running on stdio");
