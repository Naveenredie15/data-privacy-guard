import { describe, expect, it } from 'vitest';
import { makeDecoy } from './decoy';

const original =
  'Send 20000 to my account 3021 4567 89, ATM card 5241 8890 1123 7765 pin 4432. Ask Meera Iyer in Chennai, she has diabetes. Meera says hi. PAN [PAN].';

describe('makeDecoy', () => {
  const decoy = makeDecoy(original);

  it('keeps length, so offsets map 1:1', () => {
    expect(decoy.text).toHaveLength(original.length);
  });

  it('removes real numbers, names and places', () => {
    for (const secret of [
      '3021 4567 89',
      '5241 8890 1123 7765',
      '4432',
      'Meera',
      'Iyer',
      'Chennai',
    ])
      expect(decoy.text).not.toContain(secret);
  });

  it('keeps context words, acronyms and placeholders', () => {
    for (const kept of [
      'Send',
      'my account',
      'ATM card',
      'pin',
      'Ask',
      'she has diabetes',
      '[PAN]',
    ])
      expect(decoy.text).toContain(kept);
  });

  it('uses the same fake for a repeated name', () => {
    const fake = decoy.text.slice(original.indexOf('Meera'), original.indexOf('Meera') + 5);
    expect(decoy.text.split(fake)).toHaveLength(3);
  });

  it('maps a span the cloud found back to the real value', () => {
    const at = original.indexOf('3021 4567 89');
    const decoySpan = decoy.text.slice(at, at + 12);
    expect(decoy.originalsOf(decoySpan)).toEqual(['3021 4567 89']);
    const nameAt = original.indexOf('Meera Iyer');
    expect(decoy.originalsOf(decoy.text.slice(nameAt, nameAt + 10))).toEqual(['Meera Iyer']);
  });
});
