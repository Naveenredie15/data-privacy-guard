import { digitsOnly, isValidLuhn } from '../validators';
import { hasContextBefore, type RuleDetector } from './types';

const group = 'financial' as const;

const ACCOUNT_WORDS =
  /\b(?:a\/c|acct|account|acc(?:\.|ount)? ?(?:no|number)|ac no|bank|khata)\b|खाता/i;

export const financialDetectors: RuleDetector[] = [
  {
    id: 'financial.card',
    type: 'CARD_NUMBER',
    group,
    pattern: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g,
    validate: (value) => {
      const d = digitsOnly(value);
      return d.length >= 13 && d.length <= 19 && isValidLuhn(d);
    },
    reason: '13–19 digits that pass the card (Luhn) checksum',
  },
  {
    id: 'financial.bank-account',
    type: 'BANK_ACCOUNT',
    group,
    pattern: /(?<!\d)\d{9,18}(?!\d)/g,
    validate: (_value, ctx) => hasContextBefore(ctx, ACCOUNT_WORDS),
    reason: 'Long number near words like "account" or "a/c"',
  },
  {
    id: 'financial.ifsc',
    type: 'IFSC',
    group,
    pattern: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g,
    reason: 'Matches the IFSC format (bank branch code)',
  },
  {
    id: 'financial.upi',
    type: 'UPI_ID',
    group,
    // Handle has no dot (that would make it an email). Runs after the email detector.
    pattern: /\b[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,63}\b(?![.-]?[A-Za-z0-9])/g,
    reason: 'Matches the UPI ID format (name@bank)',
  },
];
