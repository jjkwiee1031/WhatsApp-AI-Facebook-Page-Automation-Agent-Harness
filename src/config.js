import dotenv from 'dotenv';

// Load .env, override with any process.env
dotenv.config();

const config = {
  // Facebook
  facebookPageId: (process.env.FACEBOOK_PAGE_ID || '').trim(),
  facebookAccessToken: (process.env.FACEBOOK_ACCESS_TOKEN || '').trim(),
  facebookGraphUrl: (process.env.FACEBOOK_GRAPH_URL || 'https://graph.facebook.com/v21.0').trim(),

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
