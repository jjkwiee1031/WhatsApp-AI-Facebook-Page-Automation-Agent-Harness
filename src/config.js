import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load .env from the project root, even when the process was started elsewhere
// (MCP server spawn).
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// .env wins over the ambient environment: placeholder values exported into the
// shell (e.g. copied from .env.example before pi started) must not shadow the
// real credentials, which silently produced OAuth 190 "Cannot parse access token".
dotenv.config({ path: path.join(projectRoot, '.env'), override: true });

// FACEBOOK_GRAPH_URL must be given in full, including the Graph API version.
// Nothing is defaulted or inferred: a missing or versionless URL is an error.
function resolveGraphUrl() {
  const raw = (process.env.FACEBOOK_GRAPH_URL || '').trim();
  if (!raw) {
    throw new Error('Missing required env var FACEBOOK_GRAPH_URL (full Graph API URL including the version, e.g. https://graph.facebook.com/vXX.0)');
  }
  const base = raw.replace(/\/+$/, '');
  if (!/\/v\d+\.\d+$/.test(base)) {
    throw new Error(`FACEBOOK_GRAPH_URL must end with a Graph API version (v<major>.<minor>), got: ${raw}`);
  }
  return base;
}

const config = {
  // Facebook
  facebookPageId: (process.env.FACEBOOK_PAGE_ID || '').trim(),
  facebookAccessToken: (process.env.FACEBOOK_ACCESS_TOKEN || '').trim(),
  facebookGraphUrl: resolveGraphUrl(),

  // Threads (graph.threads.com or graph.threads.net both work; .com is the documented
  // default). The URL must include the API version.
  threadsUserId: (process.env.THREADS_USER_ID || '').trim(),
  threadsAccessToken: (process.env.THREADS_ACCESS_TOKEN || '').trim(),
  threadsGraphUrl:
    (process.env.THREADS_GRAPH_URL || '').trim().replace(/\/+$/, '') || 'https://graph.threads.com/v1.0',

  nodeEnv: process.env.NODE_ENV || 'development',

  isValid() {
    const missing = [];
    if (!this.facebookAccessToken) missing.push('FACEBOOK_ACCESS_TOKEN');
    if (!this.facebookPageId) missing.push('FACEBOOK_PAGE_ID');
    if (missing.length > 0) {
      console.error(`Missing required env vars: ${missing.join(', ')}`);
      console.error('Copy .env.example to .env and fill in your values.');
      return false;
    }
    return true;
  },
};

export default config;
