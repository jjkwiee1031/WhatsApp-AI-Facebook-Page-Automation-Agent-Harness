import OpenAI from 'openai';
import config from './config.js';

const openai = new OpenAI({
  baseURL: config.aiBaseURL,
  apiKey: config.aiApiKey,
});

const REAL_ESTATE_PROMPT = `
You are a real estate social media expert. Transform the user's message into a professional Facebook post for a property agent page.

Guidelines:
- Professional real estate listing tone
- Include relevant emojis (🏠 🏡 🔑 📍 💰 ✨)
- Structure: Hook → Property details → Call to action → Contact info
- Use hashtags: #RealEstate #PropertyForSale #[Location] #JustListed #DreamHome
- Keep under 2200 characters (Facebook limit)
- Add line breaks for readability

Input message types you'll receive:
1. Property inquiry/description from client
2. Agent sharing a new listing
3. Open house announcement
4. Price update/reduction
5. General property discussion

Output ONLY the Facebook post text, no extra commentary.
`.trim();

export async function transformToFacebookPost(message, authorName = 'Client') {
  const response = await openai.chat.completions.create({
    model: config.aiModel,
    messages: [
      { role: 'system', content: REAL_ESTATE_PROMPT },
      { role: 'user', content: `From: ${authorName}\nMessage: ${message}` },
    ],
    temperature: 0.7,
    max_tokens: 1500,
  });

  return response.choices[0].message.content?.trim() || '';
}

export async function generateImagePrompt(message) {
  // Optional: generate image prompt for property photos
  const response = await openai.chat.completions.create({
    model: config.aiModel,
    messages: [
      {
        role: 'system',
        content: 'Generate a detailed image generation prompt for a property photo based on the message. Focus on architecture, lighting, staging. Return ONLY the prompt.',
      },
      { role: 'user', content: message },
    ],
    temperature: 0.5,
    max_tokens: 300,
  });

  return response.choices[0].message.content?.trim() || '';
}

export default { transformToFacebookPost, generateImagePrompt };