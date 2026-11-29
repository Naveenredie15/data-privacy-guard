import { contactDetectors } from './contact';
import { financialDetectors } from './financial';
import { indianIdDetectors } from './indian-ids';
import { secretDetectors } from './secrets';
import type { RuleDetector } from './types';

export type { RuleDetector } from './types';

/**
 * All rule detectors, in priority order. When two matches overlap, the one
 * from the earlier detector wins. Order rationale:
 *  1. Secrets — long, very specific patterns (a DB URL can contain an email).
 *  2. Indian IDs — GSTIN before PAN, Aadhaar before card/phone.
 *  3. Email before UPI (an email also looks like a UPI ID).
 *  4. Bank account (needs context words) before phone.
 */
export const RULE_DETECTORS: readonly RuleDetector[] = [
  ...secretDetectors,
  ...indianIdDetectors,
  ...contactDetectors.filter((d) => d.type === 'EMAIL'),
  ...financialDetectors,
  ...contactDetectors.filter((d) => d.type !== 'EMAIL'),
];
