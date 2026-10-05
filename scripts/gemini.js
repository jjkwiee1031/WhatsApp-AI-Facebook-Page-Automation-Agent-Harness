import OpenAI from "openai";
import config from "../src/config.js";

const openai = new OpenAI({
  apiKey: config.aiApiKey,
  baseURL: config.aiBaseURL,
});

const response = await openai.chat.completions.create({
  model: config.aiModel,
  messages: [
    { role: "user", content: "Reply with Hello" },
  ],
});

console.log(response.choices[0].message.content);