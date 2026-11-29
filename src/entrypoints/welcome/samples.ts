import { scanWithRules, verifyAiCandidates } from '@/core/engine';
import { applyReplacements, PlaceholderVault, planReplacements } from '@/core/masking';
import type { EntityType, Finding } from '@/core/types';

/**
 * Fixed practice inputs with their expected output. All values are fake (the
 * rules forbid real PII in the repo). Keys are assembled from parts so secret
 * scanners don't flag this file.
 */
const fake = (...parts: string[]) => parts.join('');

export interface Sample {
  id: string;
  title: string;
  hint: string;
  text: string;
  /** What the AI check is expected to add (rules are computed live). */
  ai: { text: string; label: string }[];
  /** Rule types this sample must trigger (kept honest by a unit test). */
  ruleTypes: EntityType[];
}

export const SAMPLES: Sample[] = [
  {
    id: 'tax',
    title: 'Tax help',
    hint: 'Indian IDs — rules',
    text: 'Help me fill my ITR. My PAN is ABCPE1234F, Aadhaar 2341 2341 2346, GSTIN 27ABCPE1234F1Z5, phone 98765 43210, email tax.help@example.com.',
    ai: [],
    ruleTypes: ['PAN', 'AADHAAR', 'GSTIN', 'PHONE', 'EMAIL'],
  },
  {
    id: 'payments',
    title: 'Payments',
    hint: 'Card, UPI, bank — rules',
    text: 'Refund failed. Card 4111 1111 1111 1111, UPI shop.payments@oksbi, account number 30214567891, IFSC SBIN0001234.',
    ai: [],
    ruleTypes: ['CARD_NUMBER', 'UPI_ID', 'BANK_ACCOUNT', 'IFSC'],
  },
  {
    id: 'bank-health',
    title: 'Bank + health',
    hint: 'Only the AI check finds these',
    text: 'Send 20000 to my account 3021 4567 89, ATM pin 4432. My mother lives at Flat 4B, MG Road, Pune and has diabetes. My CTC is 18 LPA.',
    ai: [
      { text: '3021 4567 89', label: 'Bank account number' },
      { text: '4432', label: 'ATM PIN' },
      { text: 'Flat 4B, MG Road, Pune', label: 'Home address' },
      { text: 'diabetes', label: 'Medical condition' },
      { text: '18 LPA', label: 'Salary' },
    ],
    ruleTypes: [],
  },
  {
    id: 'code',
    title: 'Code bug',
    hint: 'Developer secrets — rules',
    text: `Why does this fail? client = OpenAI(api_key="${fake('sk-proj-', 'EXAMPLEexample0123456789abcd')}") and DB_URL=${fake('postgres://', 'admin:', 'hunter2pass', '@db.internal:5432/app')}`,
    ai: [],
    ruleTypes: ['API_KEY', 'CONNECTION_STRING'],
  },
  {
    id: 'work',
    title: 'Work secret',
    hint: 'Confidential — AI check',
    text: 'Draft an email: our client under NDA plans to launch Project Falcon in March, and the deal is worth 42 crore. Internal login password: Falcon@2026',
    ai: [
      { text: 'Project Falcon', label: 'Confidential codename' },
      { text: '42 crore', label: 'Deal value' },
    ],
    ruleTypes: ['SECRET'],
  },
];

export interface ExpectedOutput {
  findings: Finding[];
  masked: string;
}

/** Expected result for a sample: live rules + the expected AI items, then masked like the extension does. */
export function expectedOutput(sample: Sample): ExpectedOutput {
  const rules = scanWithRules(sample.text);
  const ai = verifyAiCandidates(sample.text, sample.ai, rules);
  const findings = [...rules, ...ai].sort((a, b) => a.start - b.start);
  const masked = applyReplacements(sample.text, planReplacements(findings, new PlaceholderVault()));
  return { findings, masked };
}
