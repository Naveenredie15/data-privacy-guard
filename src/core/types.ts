/**
 * Shared domain types. Everything in `src/core` is pure TypeScript with no
 * browser or extension APIs, so it can be unit-tested and reused anywhere.
 */

export const DETECTOR_GROUPS = ['indian_id', 'financial', 'contact', 'secret', 'context'] as const;
export type DetectorGroup = (typeof DETECTOR_GROUPS)[number];

export const ENTITY_TYPES = [
  // Indian IDs
  'AADHAAR',
  'PAN',
  'VOTER_ID',
  'PASSPORT',
  'GSTIN',
  // Financial
  'CARD_NUMBER',
  'BANK_ACCOUNT',
  'IFSC',
  'UPI_ID',
  // Contact
  'PHONE',
  'EMAIL',
  // Developer secrets
  'API_KEY',
  'JWT',
  'PRIVATE_KEY',
  'CONNECTION_STRING',
  'SECRET',
  // Context (on-device AI)
  'ADDRESS',
  'SALARY',
  'MEDICAL',
  'CONFIDENTIAL',
  'ID_NUMBER',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** Where a finding came from. Shown to the user so they know why it was flagged. */
export type FindingSource = 'rule' | 'on_device_ai' | 'cloud_ai';

export interface Finding {
  type: EntityType;
  group: DetectorGroup;
  /** Inclusive start offset in the scanned text. */
  start: number;
  /** Exclusive end offset in the scanned text. */
  end: number;
  /** The sensitive value itself. Keep in memory only — never log or persist. */
  value: string;
  source: FindingSource;
  /** Short, human-readable explanation; empty for AI findings with a label. Never contains the value. */
  reason: string;
  /**
   * AI findings only: the model's own name for what it found ("ATM PIN",
   * "Stripe API key"). More specific than `type`. Never contains the value.
   */
  label?: string;
}

/** What to call a finding in the UI: the AI's specific label, else the type's label. */
export function findingLabel(f: Pick<Finding, 'type' | 'label'>): string {
  return f.label ?? ENTITY_INFO[f.type].label;
}

export interface EntityInfo {
  label: string;
  group: DetectorGroup;
}

export const ENTITY_INFO: Record<EntityType, EntityInfo> = {
  AADHAAR: { label: 'Aadhaar number', group: 'indian_id' },
  PAN: { label: 'PAN', group: 'indian_id' },
  VOTER_ID: { label: 'Voter ID', group: 'indian_id' },
  PASSPORT: { label: 'Passport number', group: 'indian_id' },
  GSTIN: { label: 'GSTIN', group: 'indian_id' },
  CARD_NUMBER: { label: 'Card number', group: 'financial' },
  BANK_ACCOUNT: { label: 'Bank account', group: 'financial' },
  IFSC: { label: 'IFSC code', group: 'financial' },
  UPI_ID: { label: 'UPI ID', group: 'financial' },
  PHONE: { label: 'Phone number', group: 'contact' },
  EMAIL: { label: 'Email address', group: 'contact' },
  API_KEY: { label: 'API key', group: 'secret' },
  JWT: { label: 'JWT token', group: 'secret' },
  PRIVATE_KEY: { label: 'Private key', group: 'secret' },
  CONNECTION_STRING: { label: 'Database connection string', group: 'secret' },
  SECRET: { label: 'Password or token', group: 'secret' },
  ADDRESS: { label: 'Address', group: 'context' },
  SALARY: { label: 'Salary or income', group: 'context' },
  MEDICAL: { label: 'Medical detail', group: 'context' },
  CONFIDENTIAL: { label: 'Confidential detail', group: 'context' },
  ID_NUMBER: { label: 'ID or account number', group: 'context' },
};

export const GROUP_LABELS: Record<DetectorGroup, string> = {
  indian_id: 'Indian IDs',
  financial: 'Financial',
  contact: 'Contact details',
  secret: 'Developer secrets',
  context: 'Personal context (AI check)',
};

export function isEntityType(value: unknown): value is EntityType {
  return typeof value === 'string' && (ENTITY_TYPES as readonly string[]).includes(value);
}
