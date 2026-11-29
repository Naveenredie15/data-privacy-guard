import type { EntityType } from './types';

/**
 * The AI names what it finds in its own words ("ATM PIN", "Stripe API key").
 * This files that label under one of our types, on the device, so the model
 * doesn't spend time writing a type code. First match wins: specific before general.
 */
const RULES: [RegExp, EntityType][] = [
  [/aa?dh?aa?r|\buid\b/i, 'AADHAAR'],
  [/\bpan\b|permanent account/i, 'PAN'],
  [/voter|epic/i, 'VOTER_ID'],
  [/passport/i, 'PASSPORT'],
  [/\bgst/i, 'GSTIN'],
  [/\bifsc/i, 'IFSC'],
  [/\bupi\b|vpa/i, 'UPI_ID'],
  [/private key|ssh key|pem/i, 'PRIVATE_KEY'],
  [/\bjwt\b|bearer/i, 'JWT'],
  [/connection string|database url|db url|dsn/i, 'CONNECTION_STRING'],
  [/api|token|access key|secret key|client secret|webhook/i, 'API_KEY'],
  [/password|passcode|\bpin\b|\bcvv|\botp\b|secret|credential/i, 'SECRET'],
  [/credit card|debit card|card number|atm card|\bcard\b/i, 'CARD_NUMBER'],
  [/bank|account number|a\/c|acct/i, 'BANK_ACCOUNT'],
  [/phone|mobile|contact number|whatsapp/i, 'PHONE'],
  [/e-?mail/i, 'EMAIL'],
  [/address|street|flat|house|apartment|pin ?code|postal|zip/i, 'ADDRESS'],
  [/salary|income|\bctc\b|pay ?slip|compensation|balance|net worth|bonus/i, 'SALARY'],
  [
    /medical|health|diagnos|condition|disease|illness|medicine|medication|prescription|test result|treatment|allerg|pregnan/i,
    'MEDICAL',
  ],
  [
    /confidential|internal|client|revenue|deal|contract|nda|unreleased|project|trade secret/i,
    'CONFIDENTIAL',
  ],
];

export function typeFromLabel(label: string): EntityType {
  for (const [re, type] of RULES) if (re.test(label)) return type;
  // Any other ID, policy, employee or reference number.
  return 'ID_NUMBER';
}
