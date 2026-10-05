#!/usr/bin/env node
import { transformToFacebookPost } from '../src/ai.js';
import { postToFacebook } from '../src/facebook.js';
import config from '../src/config.js';

const message = process.argv.slice(2).join(' ');

if (!message) {
  console.log('Usage: node scripts/post.js <your message here>');
  console.log('Example: node scripts/post.js "New listing: 3BR house in Bukit Bintang"');
  process.exit(1);
}

async function main() {
  if (!config.isValid()) process.exit(1);

  console.log('🤖 Transforming message...');
  const post = await transformToFacebookPost(message);
  console.log(`\n📋 Generated Post:\n${'─'.repeat(40)}\n${post}\n${'─'.repeat(40)}\n`);

  const confirm = await new Promise(r => {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.once('data', d => { r(d.toString().trim().toLowerCase() === 'y'); });
  });

  if (confirm === 'y' || confirm === 'yes') {
    const result = await postToFacebook(post);
    if (result.success) {
      console.log(`✅ Posted! ID: ${result.postId}`);
    } else {
      console.log(`❌ Failed: ${result.error}`);
    }
  } else {
    console.log('Cancelled.');
  }
}

main().catch(console.error);