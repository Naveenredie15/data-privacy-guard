import type { EntityType } from '@/core/types';

/**
 * Labelled test set for the rule engine. Secrets are assembled at runtime from
 * fragments so secret scanners don't flag this file. All values are fake.
 */
export interface Sample {
  name: string;
  text: string;
  expected: { type: EntityType; value: string }[];
}

const fake = (...parts: string[]) => parts.join('');

const GITHUB = fake('ghp_', 'A1b2C3d4E5f6G7h8I9j0'.repeat(2));
const OPENAI = fake('sk-proj-', 'EXAMPLEexample0123456789abcd');
const ANTHROPIC = fake('sk-ant-', 'api03-EXAMPLEexample0123456789');
const GOOGLE = fake('AIza', 'SyEXAMPLE0123456789abcdefghijklmnop');
const AWS = fake('AKIA', 'IOSFODNN7EXAMPLE');
const STRIPE = fake('sk_test_', 'EXAMPLE0123456789abcdefgh');
const JWT = fake(
  'eyJhbGciOiJIUzI1NiJ9',
  '.',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  '.',
  'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
);
const PG = fake('postgres://', 'admin:', 'hunter2pass', '@db.internal:5432/app');

export const SAMPLES: Sample[] = [
  // --- Indian IDs ---
  {
    name: 'aadhaar spaced',
    text: 'My Aadhaar is 2341 2341 2346, please help.',
    expected: [{ type: 'AADHAAR', value: '2341 2341 2346' }],
  },
  {
    name: 'aadhaar compact',
    text: 'aadhaar: 498765432102',
    expected: [{ type: 'AADHAAR', value: '498765432102' }],
  },
  {
    name: 'aadhaar bad checksum is ignored',
    text: 'Order id 2341 2341 2345 shipped',
    expected: [],
  },
  {
    name: 'aadhaar masked',
    text: 'Masked copy shows XXXX XXXX 2346',
    expected: [{ type: 'AADHAAR', value: 'XXXX XXXX 2346' }],
  },
  {
    name: 'pan',
    text: 'PAN ABCPE1234F for filing',
    expected: [{ type: 'PAN', value: 'ABCPE1234F' }],
  },
  {
    name: 'pan in lowercase',
    text: 'and pan is abcpk1234q ok',
    expected: [{ type: 'PAN', value: 'abcpk1234q' }],
  },
  {
    name: 'gstin wins over pan',
    text: 'GSTIN 27ABCPE1234F1Z5',
    expected: [{ type: 'GSTIN', value: '27ABCPE1234F1Z5' }],
  },
  {
    name: 'voter id',
    text: 'Voter card ABC1234567',
    expected: [{ type: 'VOTER_ID', value: 'ABC1234567' }],
  },
  {
    name: 'passport needs context',
    text: 'Passport no J8369854 expires soon',
    expected: [{ type: 'PASSPORT', value: 'J8369854' }],
  },
  { name: 'passport-like code without context', text: 'Model J8369854 is in stock', expected: [] },
  // --- Financial ---
  {
    name: 'card',
    text: 'Card 4111 1111 1111 1111 exp 12/29',
    expected: [{ type: 'CARD_NUMBER', value: '4111 1111 1111 1111' }],
  },
  {
    name: 'bank account with context',
    text: 'Send to a/c no 123456789012 at HDFC0001234',
    expected: [
      { type: 'BANK_ACCOUNT', value: '123456789012' },
      { type: 'IFSC', value: 'HDFC0001234' },
    ],
  },
  { name: 'long number without context', text: 'Invoice 123456789012 is due', expected: [] },
  {
    name: 'upi',
    text: 'Pay me at ravi.kumar@okhdfcbank today',
    expected: [{ type: 'UPI_ID', value: 'ravi.kumar@okhdfcbank' }],
  },
  // --- Contact ---
  {
    name: 'email not upi',
    text: 'Mail priya@example.co.in',
    expected: [{ type: 'EMAIL', value: 'priya@example.co.in' }],
  },
  {
    name: 'phone',
    text: 'Call +91 98765 43210 after 6',
    expected: [{ type: 'PHONE', value: '+91 98765 43210' }],
  },
  // --- Secrets ---
  {
    name: 'github token',
    text: `token: ${GITHUB}`,
    expected: [{ type: 'API_KEY', value: GITHUB }],
  },
  {
    name: 'openai key',
    text: `OPENAI_API_KEY=${OPENAI}`,
    expected: [{ type: 'API_KEY', value: OPENAI }],
  },
  {
    name: 'anthropic key',
    text: `use ${ANTHROPIC} in prod`,
    expected: [{ type: 'API_KEY', value: ANTHROPIC }],
  },
  { name: 'google key', text: `key=${GOOGLE}`, expected: [{ type: 'API_KEY', value: GOOGLE }] },
  { name: 'aws key', text: `aws id ${AWS}`, expected: [{ type: 'API_KEY', value: AWS }] },
  { name: 'stripe key', text: `stripe ${STRIPE}`, expected: [{ type: 'API_KEY', value: STRIPE }] },
  { name: 'jwt', text: `Bearer ${JWT}`, expected: [{ type: 'JWT', value: JWT }] },
  {
    name: 'connection string wins over email-ish',
    text: `DATABASE_URL=${PG}`,
    expected: [{ type: 'CONNECTION_STRING', value: PG }],
  },
  {
    name: 'connection string at the end of a sentence',
    text: `It fails with ${PG}. Why?`,
    expected: [{ type: 'CONNECTION_STRING', value: PG }],
  },
  {
    name: 'password assignment',
    text: 'password = "S3cretPass!"',
    expected: [{ type: 'SECRET', value: 'S3cretPass!' }],
  },
  // --- Clean text ---
  {
    name: 'clean prose',
    text: 'Can you explain how Aadhaar verification works in general?',
    expected: [],
  },
  {
    name: 'placeholders are not re-detected',
    text: 'My PAN is [PAN_1] and Aadhaar [AADHAAR_1].',
    expected: [],
  },
  { name: 'short numbers', text: 'I have 3 kids and earn 12 lakh', expected: [] },
];
