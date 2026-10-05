import whatsapp from "./whatsapp.js";
import { transformToFacebookPost } from "./ai.js";
import { postToFacebook, getPageInfo } from "./facebook.js";
import config from "./config.js";
import qrcode from "qrcode-terminal";
import readline from "node:readline";

const conversations = new Map();
import {
  TRIGGER_PREFIXES,
  isTriggerMessage,
  extractContent,
  sendReply,
} from "./pipeline.js";

let shuttingDown = false;

async function processTriggerMessage(message) {
  const chatId = message.jid;

  try {
    const authorName = message.pushName || "Unknown";

    console.log(
      `📨 Processing trigger from ${authorName} in chat ${chatId}`
    );

    if (!conversations.has(chatId)) {
      conversations.set(chatId, []);
    }

    const history = conversations.get(chatId);
    const content = extractContent(message);

    if (!content) {
      await sendReply(
        chatId,
        "❌ No content to post. Usage: /post Your property details here"
      );
      return;
    }

    history.push({ role: "user", content });

    await sendReply(chatId, "🤖 Creating your Facebook post...");

    console.log("🤖 Transforming with AI...");

    const facebookPost = await transformToFacebookPost(
      content
    );

    history.push({
      role: "assistant",
      content: facebookPost,
    });

    const preview =
      `📋 Preview:\n\n${facebookPost}\n\n` +
      "(This workflow currently posts automatically.)";

    await sendReply(chatId, preview);

    console.log("📤 Posting to Facebook...");

    const result = await postToFacebook(facebookPost);

    if (result.success) {
      await sendReply(
        chatId,
        `✅ Posted to Facebook! Post ID: ${result.postId}`
      );
    } else {
      await sendReply(
        chatId,
        `❌ Failed to post: ${result.error}`
      );
    }
  } catch (error) {
    console.error("Error processing message:", error);

    try {
      await sendReply(
        chatId,
        "❌ Error processing your request. Check the logs."
      );
    } catch (replyError) {
      console.error(
        "Could not send error reply:",
        replyError.message
      );
    }
  }
}

async function handleMessage(message) {
  console.log("\n📩 Message received:", {
    jid: message.jid,
    fromMe: message.fromMe,
    pushName: message.pushName,
    text: message.text,
  });

  if (!message.fromMe) return;

  const text = message.text?.trim();

  if (!text) return;
  if (!isTriggerMessage(message)) return;

  console.log("🎯 Trigger message detected.");

  await processTriggerMessage(message);
}

function setupTerminalCommands() {
  if (!process.stdin.isTTY) {
    console.log(
      "No interactive terminal detected; terminal commands disabled."
    );
    return;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "whatsapp> ",
  });

  console.log("Terminal commands: status, qr, help, quit");
  rl.prompt();

  rl.on("line", async (line) => {
    const command = line.trim().toLowerCase();

    try {
      switch (command) {
        case "status":
          console.dir(whatsapp.getStatus(), { depth: 3 });
          break;

        case "qr": {
          const qr = whatsapp.getQRCode();

          if (qr) {
            qrcode.generate(qr, { small: true });
          } else {
            console.log(
              "No QR currently available. Status:",
              whatsapp.getStatus().status
            );
          }
          break;
        }

        case "help":
          console.log("Commands: status, qr, help, quit");
          break;

        case "quit":
          rl.close();
          await shutdown();
          return;

        case "":
          break;

        default:
          console.log("Unknown command. Type help.");
      }
    } catch (error) {
      console.error("Terminal command failed:", error.message);
    }

    if (!shuttingDown) {
      rl.prompt();
    }
  });
}

async function shutdown() {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log("\n🛑 Stopping WhatsApp listener...");

  await whatsapp.disconnect();

  process.exit(0);
}

async function main() {
  console.log("🚀 Starting Property Post Agent...\n");

  if (!config.isValid()) {
    process.exitCode = 1;
    return;
  }

  console.log("🔐 Verifying Facebook Page...");

  const pageInfo = await getPageInfo();

  if (!pageInfo) {
    console.error(
      "❌ Could not verify Facebook Page. Check your token."
    );
    process.exitCode = 1;
    return;
  }

  console.log(`📘 Connected to: ${pageInfo.name}\n`);
  console.log("📱 Starting WhatsApp client...");

  whatsapp.on("status", (state) => {
    console.log(`[WhatsApp] ${state.status}`);
  });

  whatsapp.on("qr", ({ qr }) => {
    console.log(
      "\nScan with WhatsApp → Linked devices → Link a device:\n"
    );
    qrcode.generate(qr, { small: true });
  });

  whatsapp.on("ready", ({ user }) => {
    console.log(
      "✅ WhatsApp connected:",
      user?.id ?? "user ID unavailable"
    );
  });

  whatsapp.on("message", (message) => {
    void handleMessage(message).catch((error) => {
      console.error("Message handler failed:", error);
    });
  });

  whatsapp.on("error", (error) => {
    console.error("[WhatsApp error]", error.message);
  });

  const result = await whatsapp.connect();

  console.log("WhatsApp initial status:", result.status);

  setupTerminalCommands();

  console.log("\n🎯 Property Post Agent is running.");
  console.log(
    "Send /post <property details> from your own WhatsApp account."
  );
  console.log("Trigger prefixes:", TRIGGER_PREFIXES.join(", "));
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());

main().catch((error) => {
  console.error("Failed to start Property Post Agent:", error);
  process.exitCode = 1;
});