import { describe, expect, it } from 'vitest';
import { digitsOnly, isValidLuhn, isValidVerhoeff, verhoeffCheckDigit } from '.';

describe('verhoeff', () => {
  it('accepts valid numbers and rejects single-digit errors', () => {
    expect(isValidVerhoeff('234123412346')).toBe(true);
    expect(isValidVerhoeff('234123412345')).toBe(false);
  });
  it('rejects non-digits', () => {
    expect(isValidVerhoeff('2341-2341-2346')).toBe(false);
  });
  it('generates check digits that validate', () => {
    for (const base of ['23412341234', '49876543210', '10000000000']) {
      expect(isValidVerhoeff(base + verhoeffCheckDigit(base))).toBe(true);
    }
  });
});

describe('luhn', () => {
  it('validates known test card numbers', () => {
    expect(isValidLuhn('4111111111111111')).toBe(true);
    expect(isValidLuhn('5555555555554444')).toBe(true);
    expect(isValidLuhn('4111111111111112')).toBe(false);
  });
});

describe('digitsOnly', () => {
  it('strips separators', () => expect(digitsOnly('+91 98765-43210')).toBe('919876543210'));
});
