import dotenv from 'dotenv';

// Load .env, override with any process.env
dotenv.config();

const AI_PROVIDERS = {
  gemini: {
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    defaultModel: 'gemini-3.8-flash',
  },
  openrouter: {
    baseURL: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
};

const provider = (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'openrouter'))
  .trim()
  .toLowerCase();

const providerDefaults = AI_PROVIDERS[provider] || AI_PROVIDERS.gemini;

const aiApiKey = (
  process.env.AI_API_KEY ||
  (provider === 'gemini'
    ? process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY
    : process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY) ||
  ''
).trim();

const aiModel = (
  process.env.AI_MODEL ||
  (provider === 'gemini'
    ? process.env.GEMINI_MODEL || process.env.OPENROUTER_MODEL
    : process.env.OPENROUTER_MODEL || process.env.GEMINI_MODEL) ||
  providerDefaults.defaultModel
).trim();

const aiBaseURL = (
  process.env.AI_BASE_URL ||
  providerDefaults.baseURL
).trim();

const config = {
  // AI Settings
  aiProvider: provider,
  aiApiKey,
  aiModel,
  aiBaseURL,

  // Backwards compatibility aliases
  openrouterApiKey: aiApiKey,
  openrouterModel: aiModel,

  // Facebook
  facebookPageId: (process.env.FACEBOOK_PAGE_ID || '').trim(),
  facebookAccessToken: (process.env.FACEBOOK_ACCESS_TOKEN || '').trim(),
  facebookGraphUrl: (process.env.FACEBOOK_GRAPH_URL || 'https://graph.facebook.com/v21.0').trim(),

  // WhatsApp
  whatsappSession: (process.env.WHATSAPP_SESSION || 'default').trim(),

  // Environment
  nodeEnv: process.env.NODE_ENV || 'development',

  // Validation
  isValid() {
    const missing = [];
    if (!this.aiApiKey) {
      missing.push(this.aiProvider === 'gemini' ? 'GEMINI_API_KEY (or AI_API_KEY)' : 'OPENROUTER_API_KEY (or AI_API_KEY)');
    }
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