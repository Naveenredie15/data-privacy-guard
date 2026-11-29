import type { RuleDetector } from './types';

const group = 'contact' as const;

export const contactDetectors: RuleDetector[] = [
  {
    id: 'contact.email',
    type: 'EMAIL',
    group,
    pattern: /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g,
    reason: 'Email address',
  },
  {
    id: 'contact.phone-in',
    type: 'PHONE',
    group,
    pattern: /(?<![\d+])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?!\d)/g,
    reason: 'Indian mobile number format',
  },
];
