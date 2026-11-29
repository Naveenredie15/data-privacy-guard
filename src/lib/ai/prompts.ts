import { Schema } from 'firebase/ai';
import type { EntityType } from '@/core/types';

/** Entity types the on-device model is asked to find. Rules cover the rest. */
export const AI_ENTITY_TYPES = [
  'PERSON_NAME',
  'ADDRESS',
  'SALARY',
  'MEDICAL',
  'CONFIDENTIAL',
  'ID_NUMBER',
] as const satisfies readonly EntityType[];

export const DETECTION_SYSTEM_PROMPT = `You find personal or confidential details in text a user is about to send to an AI chatbot.

Return only items that are really in the text. Copy each item's text EXACTLY as written (same spelling and case). Keep each item short: the name, the address, the amount, the condition — not the whole sentence.

Types:
- PERSON_NAME: a real person's full or first name (not famous public figures, not fictional characters).
- ADDRESS: a home or office street address, or a specific location that identifies where someone lives.
- SALARY: a specific salary, income, CTC, or personal bank balance.
- MEDICAL: a diagnosis, condition, medication, or test result about a specific person.
- CONFIDENTIAL: internal company details such as client names under NDA, unreleased product names, internal revenue, deal terms.
- ID_NUMBER: any ID, bank account, card, PIN, policy, or reference number (Aadhaar, PAN, passport, employee ID, ATM card, etc.), in any format or spacing. Never label a number or code as PERSON_NAME or ADDRESS.

Ignore placeholders like [PAN_1]. Ignore generic words. If nothing is sensitive, return an empty list.
For "reason", write a few words explaining why, without repeating the item.`;

export const detectionSchema = Schema.object({
  properties: {
    items: Schema.array({
      items: Schema.object({
        properties: {
          type: Schema.enumString({ enum: [...AI_ENTITY_TYPES] }),
          text: Schema.string(),
          reason: Schema.string(),
        },
      }),
    }),
  },
});

export const REWRITE_SYSTEM_PROMPT = `You rewrite prompts that contain privacy placeholders like [AADHAAR_1] or [PERSON_NAME_2].
Rewrite the prompt so a chatbot can still help fully without the real values.
Rules: keep every placeholder exactly as written; never invent real-looking values; keep the user's intent and language; reply with the rewritten prompt only.`;

export const EXPLAIN_SYSTEM_PROMPT = `You explain privacy risks in plain, friendly English for a non-technical user in India.
In 2-3 short sentences, explain why sharing the given kind of data with an AI chatbot is risky and what could go wrong. No markdown.`;
