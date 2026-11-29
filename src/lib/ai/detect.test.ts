import { describe, expect, it } from 'vitest';
import { parseDetectionResponse } from './detect';

describe('parseDetectionResponse', () => {
  it('accepts valid model output', () => {
    const raw = JSON.stringify({
      items: [{ type: 'PERSON_NAME', text: 'Meera', reason: 'a name' }],
    });
    expect(parseDetectionResponse(raw)).toEqual([
      { type: 'PERSON_NAME', text: 'Meera', reason: 'a name' },
    ]);
  });

  it('rejects malformed JSON, wrong shapes and unknown types', () => {
    expect(parseDetectionResponse('not json')).toEqual([]);
    expect(parseDetectionResponse('{"items": "x"}')).toEqual([]);
    expect(
      parseDetectionResponse(JSON.stringify({ items: [{ type: 'AADHAAR', text: '1' }] })),
    ).toEqual([]);
  });
});
