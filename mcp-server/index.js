/**
 * MCP server for property posts: publishes to a Facebook Page and to Threads.
 *
 * The WhatsApp transport is handled by the pi extension (.pi/extensions/whatsapp-pi).
 * This server only exposes the publishing lower-half.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { postToFacebook, uploadPhoto, getPageInfo } from '../src/facebook.js';
import { postToThreads } from '../src/threads.js';
import config from '../src/config.js';

const server = new McpServer({
  name: 'property-post',
  version: '2.0.0',
});

server.tool(
  'post_to_facebook',
  'Publish a formatted post to the Facebook Page, with optional image URL',
  {
    message: z.string().describe('Post body text (max 2200 chars recommended)'),
    image_url: z.string().optional().describe('Optional public image URL to attach'),
  },
  async ({ message, image_url }) => {
    const result = await postToFacebook(message, image_url || null);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  'upload_photo',
  'Upload a photo to the Facebook Page with an optional caption',
  {
    image_url: z.string().describe('Public image URL'),
    caption: z.string().optional().describe('Photo caption'),
  },
  async ({ image_url, caption }) => {
    const result = await uploadPhoto(image_url, caption || '');
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  'facebook_page_info',
  'Get the connected Facebook Page name, id, and metadata',
  {},
  async () => {
    if (!config.facebookPageId) {
      return { content: [{ type: 'text', text: 'FACEBOOK_PAGE_ID not configured in .env' }] };
    }
    const info = await getPageInfo();
    return {
      content: [{ type: 'text', text: JSON.stringify(info, null, 2) }],
    };
  }
);

server.tool(
  'post_to_threads',
  'Publish a formatted post to Threads, with optional image URL (max 500 chars)',
  {
    message: z.string().describe('Post body text (max 500 chars — Threads hard limit)'),
    image_url: z.string().optional().describe('Optional public image URL to attach'),
  },
  async ({ message, image_url }) => {
    const result = await postToThreads(message, image_url || null);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

await server.connect(new StdioServerTransport());
console.error('property-post MCP server (facebook + threads) running on stdio');
