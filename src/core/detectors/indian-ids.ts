import { digitsOnly, isValidVerhoeff } from '../validators';
import { hasContextBefore, type RuleDetector } from './types';

const group = 'indian_id' as const;

export const indianIdDetectors: RuleDetector[] = [
  // GSTIN embeds a PAN, so it must run before the PAN detector.
  {
    id: 'indian_id.gstin',
    type: 'GSTIN',
    group,
    // Case-insensitive: people often type IDs in lowercase.
    pattern: /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/gi,
    reason: 'Matches the 15-character GSTIN format',
  },
  {
    id: 'indian_id.pan',
    type: 'PAN',
    group,
    // 4th char is the holder type (P = person, C = company, ...).
    pattern: /\b[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]\b/gi,
    reason: 'Matches the PAN format (5 letters, 4 digits, 1 letter)',
  },
  {
    id: 'indian_id.aadhaar',
    type: 'AADHAAR',
    group,
    pattern: /(?<![\d-])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d-])/g,
    validate: (value) => isValidVerhoeff(digitsOnly(value)),
    reason: '12 digits that pass the Aadhaar (Verhoeff) checksum',
  },
  {
    id: 'indian_id.aadhaar-masked',
    type: 'AADHAAR',
    group,
    pattern: /(?<![\w*])[Xx*]{4}[ -]?[Xx*]{4}[ -]?\d{4}(?!\d)/g,
    reason: 'Partly masked Aadhaar — the last 4 digits still identify you',
  },
  {
    id: 'indian_id.voter-id',
    type: 'VOTER_ID',
    group,
    pattern: /\b[A-Z]{3}\d{7}\b/g,
    reason: 'Matches the voter ID (EPIC) format',
  },
  {
    id: 'indian_id.passport',
    type: 'PASSPORT',
    group,
    pattern: /\b[A-PR-WY][1-9]\d ?\d{4}[1-9]\b/g,
    validate: (_value, ctx) => hasContextBefore(ctx, /passport|travel doc/i, 60),
    reason: 'Indian passport number format near the word "passport"',
  },
];
