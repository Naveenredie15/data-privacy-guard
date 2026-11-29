import { Schema } from 'firebase/ai';
import { ENTITY_TYPES } from '@/core/types';

/**
 * Types an AI candidate may carry. The model itself only writes `text` and a
 * free `label` ("ATM PIN"); the type is worked out on the device from the label
 * (`typeFromLabel`). Fewer tokens for Nano to write = faster checks.
 */
export const AI_ENTITY_TYPES = ENTITY_TYPES;

export const DETECTION_SYSTEM_PROMPT = `You find personal, financial or confidential details in text a user is about to send to an AI chatbot: ID numbers, account and card numbers, API keys and tokens, passwords and PINs, addresses, salary, health details, confidential business details.

For each item give:
- "text": the value copied EXACTLY as written (same spelling, case and spacing). Just the value, not the sentence.
- "label": a short, specific name for it in 1–3 words, e.g. "Aadhaar number", "API token", "ATM PIN", "Home address", "Salary", "Medical condition", "Employee ID". Never put the value in the label.

List each distinct value only once, even if it appears many times.
People's names are NOT sensitive: never return a name. A city name alone is not an address. Ignore placeholders like [PAN] or [PAN_1]. If nothing is sensitive, return an empty list.`;

export const detectionSchema = Schema.object({
  properties: {
    items: Schema.array({
      items: Schema.object({
        properties: {
          text: Schema.string(),
          label: Schema.string(),
        },
      }),
    }),
  },
});

export const REWRITE_SYSTEM_PROMPT = `You rewrite prompts that contain privacy placeholders like [AADHAAR_1] or [ADDRESS_2].
Rewrite the prompt so a chatbot can still help fully without the real values.
Rules: keep every placeholder exactly as written; never invent real-looking values; keep the user's intent and language; reply with the rewritten prompt only.`;

export const EXPLAIN_SYSTEM_PROMPT = `You explain privacy risks in plain, friendly English for a non-technical user in India.
In 2-3 short sentences, explain why sharing the given kind of data with an AI chatbot is risky and what could go wrong. No markdown.`;
