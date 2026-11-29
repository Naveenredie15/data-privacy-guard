import { describe, expect, it } from 'vitest';
import { SAMPLES } from '../../tests/fixtures/samples';
import { resolveOverlaps, sanitizeLabel, scanWithRules, verifyAiCandidates } from './engine';
import type { Finding } from './types';

describe('scanWithRules — labelled samples', () => {
  it.each(SAMPLES)('$name', ({ text, expected }) => {
    const found = scanWithRules(text).map((f) => ({ type: f.type, value: f.value }));
    expect(found).toEqual(expected);
  });

  it('offsets point at the value', () => {
    for (const { text } of SAMPLES) {
      for (const f of scanWithRules(text)) expect(text.slice(f.start, f.end)).toBe(f.value);
    }
  });
});

describe('scanWithRules — options', () => {
  it('skips disabled groups', () => {
    const text = 'PAN ABCPE1234F, mail a@b.com';
    const found = scanWithRules(text, { groups: new Set(['contact']) });
    expect(found.map((f) => f.type)).toEqual(['EMAIL']);
  });

  it('is safe to call repeatedly (no shared regex state)', () => {
    const text = 'PAN ABCPE1234F';
    expect(scanWithRules(text)).toHaveLength(1);
    expect(scanWithRules(text)).toHaveLength(1);
  });

  it('handles large input quickly', () => {
    const text = `${'lorem ipsum dolor 12345 sit amet, '.repeat(5000)}PAN ABCPE1234F`;
    const t0 = performance.now();
    const found = scanWithRules(text);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(found.at(-1)?.type).toBe('PAN');
  });
});

describe('resolveOverlaps', () => {
  const f = (start: number, end: number, type: Finding['type']): Finding => ({
    type,
    group: 'contact',
    start,
    end,
    value: 'x',
    source: 'rule',
    reason: '',
  });
  it('keeps the earlier (higher priority) finding', () => {
    const out = resolveOverlaps([f(5, 10, 'EMAIL'), f(0, 7, 'PHONE'), f(12, 14, 'PHONE')]);
    expect(out.map((x) => x.type)).toEqual(['EMAIL', 'PHONE']);
    expect(out[0]?.start).toBe(5);
  });
});

describe('verifyAiCandidates', () => {
  const text = 'Meera Iyer from Chennai has diabetes. Meera earns 18 LPA.';

  it('locates every occurrence of a verified item', () => {
    const out = verifyAiCandidates(text, [{ type: 'MEDICAL', text: 'diabetes' }], []);
    expect(out).toHaveLength(1);
    expect(text.slice(out[0]?.start, out[0]?.end)).toBe('diabetes');
    expect(out[0]?.source).toBe('on_device_ai');
  });

  it('turns a digit code labelled as address into ID_NUMBER', () => {
    const t = 'other pan is 2345678910 at 12 MG Road';
    const out = verifyAiCandidates(
      t,
      [
        { type: 'ADDRESS', text: '2345678910' },
        { type: 'ADDRESS', text: '12 MG Road' },
      ],
      [],
    );
    expect(out.map((f) => f.type)).toEqual(['ID_NUMBER', 'ADDRESS']);
  });

  it('labels findings with the source it is given (cloud)', () => {
    const out = verifyAiCandidates(
      text,
      [{ type: 'MEDICAL', text: 'diabetes' }],
      [],
      undefined,
      'cloud_ai',
    );
    expect(out[0]?.source).toBe('cloud_ai');
  });

  it('drops hallucinated items and unknown types', () => {
    const out = verifyAiCandidates(
      text,
      [
        { type: 'MEDICAL', text: 'asthma' },
        { type: 'NOT_A_TYPE', text: 'Chennai' },
        // Names are not sensitive: a name label is an unknown type and is dropped.
        { type: 'PERSON_NAME', text: 'Meera Iyer' },
      ],
      [],
    );
    expect(out).toEqual([]);
  });

  it('keeps the AI label (API token filed as API_KEY, not a number)', () => {
    const t = 'use token tok_live_9f8e7d6c5b4a in the header';
    const out = verifyAiCandidates(
      t,
      [{ type: 'API_KEY', text: 'tok_live_9f8e7d6c5b4a', label: 'payment API token' }],
      [],
    );
    expect(out[0]).toMatchObject({ type: 'API_KEY', group: 'secret', label: 'Payment API token' });
  });

  it('works out the type from the label when the model sends none', () => {
    const t = 'my api token is x7k2m9q4r8t1v5 and I live at Flat 4B, MG Road';
    const out = verifyAiCandidates(
      t,
      [
        { text: 'x7k2m9q4r8t1v5', label: 'API token' },
        { text: 'Flat 4B, MG Road', label: 'Home address' },
        { text: 'nowhere', label: 'Home address' },
        { text: 'MG Road' }, // no type and no label: dropped
      ],
      [],
    );
    expect(out.map((f) => [f.type, f.label])).toEqual([
      ['API_KEY', 'API token'],
      ['ADDRESS', 'Home address'],
    ]);
  });

  it('drops labels that carry digits or the value itself', () => {
    expect(sanitizeLabel('ATM PIN 4432', '4432')).toBe('ATM PIN');
    expect(sanitizeLabel('password sunshine', 'sunshine')).toBeUndefined();
    expect(sanitizeLabel('a very long label with far too many words', 'x')).toBeUndefined();
    expect(sanitizeLabel(undefined, 'x')).toBeUndefined();
  });

  it('never overrides rule findings', () => {
    const t = 'PAN ABCPE1234F';
    const rules = scanWithRules(t);
    const out = verifyAiCandidates(t, [{ type: 'CONFIDENTIAL', text: 'ABCPE1234F' }], rules);
    expect(out).toEqual([]);
  });

  it('removes the value from model-written reasons', () => {
    const out = verifyAiCandidates(
      text,
      [{ type: 'MEDICAL', text: 'diabetes', reason: 'mentions diabetes, a condition' }],
      [],
    );
    expect(out[0]?.reason).not.toContain('diabetes');
  });

  it('ignores placeholders and respects disabled groups', () => {
    expect(verifyAiCandidates('[PAN_1]', [{ type: 'CONFIDENTIAL', text: '[PAN_1]' }], [])).toEqual(
      [],
    );
    expect(
      verifyAiCandidates(text, [{ type: 'MEDICAL', text: 'diabetes' }], [], new Set(['secret'])),
    ).toEqual([]);
  });
});
