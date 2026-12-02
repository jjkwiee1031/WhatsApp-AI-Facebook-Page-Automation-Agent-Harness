// Threads publishing (Meta Threads API).
//
// Two-step flow: create a media container, then publish it.
//   1. POST {THREADS_GRAPH_URL}/{THREADS_USER_ID}/threads        -> { id: <creation_id> }
//   2. POST {THREADS_GRAPH_URL}/{THREADS_USER_ID}/threads_publish { creation_id } -> { id: <post_id> }
//
// Docs: https://developers.facebook.com/documentation/threads
// - Text posts: 500 characters max, API-enforced (we reject instead of truncating).
// - Image posts: media_type=IMAGE with a PUBLIC image_url; no upload endpoint for third
//   parties. JPEG/PNG, 8 MB max, aspect ratio 10:1 max.
// - Video posts are not supported here (they require polling the container status first).
// - Profile cap: 250 API-published posts per rolling 24h (carousels count as one).
// - Host may be graph.threads.com or graph.threads.net; we default to .com.
import axios from 'axios';
import config from './config.js';

const { threadsUserId, threadsAccessToken, threadsGraphUrl } = config;

const MAX_TEXT_CHARS = 500;

function apiError(error) {
  return error.response?.data?.error || error.message;
}

async function createContainer(message, imageUrl) {
  const data = {
    media_type: imageUrl ? 'IMAGE' : 'TEXT',
    text: message,
    access_token: threadsAccessToken,
  };
  if (imageUrl) data.image_url = imageUrl;

  const response = await axios.post(`${threadsGraphUrl}/${threadsUserId}/threads`, data, {
    headers: { 'Content-Type': 'application/json' },
  });
  return response.data.id;
}

async function publishContainer(creationId) {
  const response = await axios.post(
    `${threadsGraphUrl}/${threadsUserId}/threads_publish`,
    { creation_id: creationId, access_token: threadsAccessToken },
    { headers: { 'Content-Type': 'application/json' } },
  );
  return response.data.id;
}

async function postToThreads(message, imageUrl = null) {
  if (!threadsUserId || !threadsAccessToken) {
    return {
      success: false,
      error: 'Threads not configured. Set THREADS_USER_ID and THREADS_ACCESS_TOKEN.',
    };
  }
  if (!message || message.length > MAX_TEXT_CHARS) {
    return {
      success: false,
      error: `Threads text must be 1-${MAX_TEXT_CHARS} characters (got ${message?.length ?? 0}).`,
    };
  }

  try {
    const creationId = await createContainer(message, imageUrl);
    if (!creationId) {
      return { success: false, error: 'Threads container creation returned no id.' };
    }
    const postId = await publishContainer(creationId);
    return { success: true, postId };
  } catch (error) {
    const err = apiError(error);
    console.error('❌ Threads post failed:', err);
    return { success: false, error: err };
  }
}

export { postToThreads };