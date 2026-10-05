import whatsapp from "./whatsapp.js";
import { transformToFacebookPost } from "./ai.js";
import { postToFacebook } from "./facebook.js";

export const TRIGGER_PREFIXES = ["/post", "/facebook", "/fb", "!post", "@post"];

export function isTriggerMessage(message) {
  const body = message.text?.trim().toLowerCase() || "";
  return TRIGGER_PREFIXES.some((prefix) =>
    body.startsWith(prefix.toLowerCase())
  );
}

export function extractContent(messageOrText) {
  const text = typeof messageOrText === "string" ? messageOrText : messageOrText?.text || "";
  const body = text.trim();

  for (const prefix of TRIGGER_PREFIXES) {
    if (body.toLowerCase().startsWith(prefix.toLowerCase())) {
      return body.slice(prefix.length).trim();
    }
  }

  return body;
}

export async function sendReply(jid, text) {
  if (!jid) return null;
  try {
    return await whatsapp.sendMessage(jid, text);
  } catch (error) {
    console.error(`[Pipeline] Failed to send reply to ${jid}:`, error.message);
    return null;
  }
}

/**
 * Executes the full end-to-end Property Post automation:
 * 1. Extracts listing content
 * 2. Optionally sends status update to WhatsApp
 * 3. Transforms with AI into a professional Facebook post
 * 4. Optionally publishes to Facebook Page
 * 5. Optionally sends confirmation or preview to WhatsApp
 */
export async function processPropertyPost({
  messageText,
  jid = null,
  authorName = "Client",
  autoPublish = true,
}) {
  const content = extractContent(messageText);

  if (!content) {
    if (jid) {
      await sendReply(jid, "❌ No content to post. Usage: /post Your property details here");
    }
    return {
      success: false,
      error: "No property content found in message.",
    };
  }

  if (jid) {
    await sendReply(jid, "🤖 Creating your Facebook post...");
  }

  const facebookPost = await transformToFacebookPost(content, authorName);

  if (jid) {
    const preview = `📋 Preview:\n\n${facebookPost}\n\n${
      autoPublish ? "(Publishing automatically to Facebook Page...)" : "(Preview only - not published)"
    }`;
    await sendReply(jid, preview);
  }

  if (!autoPublish) {
    return {
      success: true,
      facebookPost,
      published: false,
    };
  }

  const result = await postToFacebook(facebookPost);

  if (result.success) {
    if (jid) {
      await sendReply(jid, `✅ Posted to Facebook! Post ID: ${result.postId}`);
    }
    return {
      success: true,
      facebookPost,
      published: true,
      postId: result.postId,
    };
  } else {
    if (jid) {
      await sendReply(jid, `❌ Failed to post to Facebook: ${result.error}`);
    }
    return {
      success: false,
      facebookPost,
      published: false,
      error: result.error,
    };
  }
}

export default {
  TRIGGER_PREFIXES,
  isTriggerMessage,
  extractContent,
  sendReply,
  processPropertyPost,
};
