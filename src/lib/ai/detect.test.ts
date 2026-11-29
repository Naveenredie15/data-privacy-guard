import { describe, expect, it } from 'vitest';
import { parseDetectionResponse, scrubRuleValues } from './detect';

describe('parseDetectionResponse', () => {
  it('accepts valid model output', () => {
    const raw = JSON.stringify({
      items: [{ type: 'MEDICAL', text: 'diabetes', reason: 'a condition' }],
    });
    expect(parseDetectionResponse(raw)).toEqual([
      { type: 'MEDICAL', text: 'diabetes', reason: 'a condition' },
    ]);
  });

  it('rejects malformed JSON, wrong shapes and unknown types', () => {
    expect(parseDetectionResponse('not json')).toEqual([]);
    expect(parseDetectionResponse('{"items": "x"}')).toEqual([]);
    expect(
      parseDetectionResponse(JSON.stringify({ items: [{ type: 'PERSON_NAME', text: '1' }] })),
    ).toEqual([]);
  });
});

describe('scrubRuleValues (before any cloud check)', () => {
  it('replaces IDs, cards and keys but keeps context words', () => {
    const out = scrubRuleValues(
      'Meera Iyer, Aadhaar 2341 2341 2346, pan abcpk1234q, card 4111 1111 1111 1111, has diabetes',
    );
    expect(out).toBe('Meera Iyer, Aadhaar [AADHAAR], pan [PAN], card [CARD_NUMBER], has diabetes');
    expect(out).not.toMatch(/\d{4}/);
  });
});
