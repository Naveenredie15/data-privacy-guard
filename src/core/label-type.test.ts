import { describe, expect, it } from 'vitest';
import { typeFromLabel } from './label-type';

describe('typeFromLabel', () => {
  it.each([
    ['Aadhaar number', 'AADHAAR'],
    ['Adhar', 'AADHAAR'],
    ['PAN card', 'PAN'],
    ['API token', 'API_KEY'],
    ['Stripe API key', 'API_KEY'],
    ['ATM PIN', 'SECRET'],
    ['Wi-Fi password', 'SECRET'],
    ['Home address', 'ADDRESS'],
    ['Pincode', 'ADDRESS'],
    ['Phone number', 'PHONE'],
    ['Bank account number', 'BANK_ACCOUNT'],
    ['Debit card', 'CARD_NUMBER'],
    ['Salary', 'SALARY'],
    ['Medical condition', 'MEDICAL'],
    ['Client name under NDA', 'CONFIDENTIAL'],
    ['Employee ID', 'ID_NUMBER'],
    ['Insurance policy number', 'ID_NUMBER'],
  ] as const)('%s → %s', (label, type) => {
    expect(typeFromLabel(label)).toBe(type);
  });
});
