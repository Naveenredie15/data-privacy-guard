import { describe, expect, it } from 'vitest';
import { scanWithRules } from './engine';
import {
  applyReplacements,
  findKnownPlaceholders,
  PlaceholderVault,
  placeholderName,
  planReplacements,
  previewValue,
} from './masking';

describe('masking', () => {
  it('replaces findings with numbered placeholders and reuses them for repeats', () => {
    const text = 'PAN ABCPE1234F, again ABCPE1234F, other PAN ZZZPZ9999Z';
    const vault = new PlaceholderVault();
    const masked = applyReplacements(text, planReplacements(scanWithRules(text), vault));
    expect(masked).toBe('PAN [PAN_1], again [PAN_1], other PAN [PAN_2]');
    expect(vault.lookup('[PAN_2]')?.value).toBe('ZZZPZ9999Z');
  });

  it('keeps numbering stable across messages in the same tab', () => {
    const vault = new PlaceholderVault();
    const a = 'mail a@x.com';
    const b = 'mail b@x.com';
    applyReplacements(a, planReplacements(scanWithRules(a), vault));
    expect(applyReplacements(b, planReplacements(scanWithRules(b), vault))).toBe('mail [EMAIL_2]');
  });

  it('masked output contains no rule findings', () => {
    const text = 'Aadhaar 2341 2341 2346, card 4111 1111 1111 1111, mail x@y.in';
    const masked = applyReplacements(
      text,
      planReplacements(scanWithRules(text), new PlaceholderVault()),
    );
    expect(scanWithRules(masked)).toEqual([]);
  });

  it('finds only placeholders the vault knows', () => {
    const vault = new PlaceholderVault();
    vault.placeholderFor('PAN', 'ABCPE1234F');
    const found = findKnownPlaceholders('see [PAN_1] and [PAN_9]', vault);
    expect(found.map((m) => m.placeholder)).toEqual(['[PAN_1]']);
  });

  it('clear() forgets everything', () => {
    const vault = new PlaceholderVault();
    vault.placeholderFor('PAN', 'ABCPE1234F');
    vault.clear();
    expect(vault.size).toBe(0);
    expect(vault.placeholderFor('PAN', 'X')).toBe('[PAN_1]');
  });

  it('previewValue hides most of the value', () => {
    expect(previewValue('2341 2341 2346')).toMatch(/•+2346$/);
    expect(previewValue('abc')).toBe('•••');
  });
});

describe('AI labels in placeholders', () => {
  it('names the placeholder after the AI label, and restores its label', () => {
    const vault = new PlaceholderVault();
    expect(vault.placeholderFor('SECRET', '4432', 'ATM PIN')).toBe('[ATM_PIN_1]');
    expect(vault.placeholderFor('SECRET', '9911', 'ATM PIN')).toBe('[ATM_PIN_2]');
    expect(vault.placeholderFor('SECRET', 'x1y2z3')).toBe('[SECRET_1]');
    expect(vault.lookup('[ATM_PIN_1]')).toEqual({
      value: '4432',
      type: 'SECRET',
      label: 'ATM PIN',
    });
    expect(placeholderName('Stripe API key')).toBe('STRIPE_API_KEY');
  });
});
