import { describe, expect, it } from 'vitest';
import { isSafeDeletion, singleDeletion } from './edit-reuse';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i + 1}`).join(' ');

/** Removes `text[start, end)` from `text`. */
const cut = (text: string, start: number, end: number) => text.slice(0, start) + text.slice(end);

describe('singleDeletion', () => {
  it('finds one removed range', () => {
    expect(singleDeletion('abc def', 'abc')).toEqual({ start: 3, end: 7 });
    expect(singleDeletion('abc def', 'def')).toEqual({ start: 0, end: 4 });
  });
  it('rejects insertions, replacements, equal text and two separate deletions', () => {
    expect(singleDeletion('abc', 'abcd')).toBeNull();
    expect(singleDeletion('abc', 'abx')).toBeNull();
    expect(singleDeletion('abc', 'abc')).toBeNull();
    expect(singleDeletion('one two three four', 'two four')).toBeNull();
  });
});

describe('isSafeDeletion', () => {
  const text = words(100);

  it('100 words, last word deleted → safe, no new check', () => {
    expect(isSafeDeletion(text, text.slice(0, text.lastIndexOf(' ')), [])).toBe(true);
  });

  it('100 words, whole 50th word deleted → safe', () => {
    const at = text.indexOf(' word50 ');
    expect(isSafeDeletion(text, cut(text, at, at + ' word50'.length), [])).toBe(true);
  });

  it('100 words, 3 characters removed inside the 50th word → check again', () => {
    const at = text.indexOf('word50');
    expect(isSafeDeletion(text, cut(text, at + 1, at + 4), [])).toBe(false);
  });

  it('flagged 50th word cut by 3 characters → check again', () => {
    const t = 'my atm pin is 443211 please keep it';
    const f = { start: t.indexOf('443211'), end: t.indexOf('443211') + 6 };
    expect(isSafeDeletion(t, cut(t, f.start + 2, f.start + 5), [f])).toBe(false);
  });

  it('flagged value deleted entirely → safe (nothing of it is left)', () => {
    const t = 'my atm pin is 4432 please';
    const f = { start: t.indexOf('4432'), end: t.indexOf('4432') + 4 };
    expect(isSafeDeletion(t, cut(t, f.start - 1, f.end), [f])).toBe(true);
  });

  it('part of a multi-word flagged address deleted (whole word) → check again', () => {
    const t = 'I live at Flat 4B, MG Road, Pune and work here';
    const f = { start: t.indexOf('Flat'), end: t.indexOf('Pune') + 4 };
    const at = t.indexOf(', Pune');
    expect(isSafeDeletion(t, cut(t, at, at + 6), [f])).toBe(false);
  });

  it('deleting text right after a flagged value (touching, not overlapping) → safe', () => {
    const t = 'pin 4432 and more words';
    const f = { start: 4, end: 8 };
    expect(isSafeDeletion(t, cut(t, 8, 12), [f])).toBe(true);
  });

  it('deleting the space that joins two numbers ("44 32" → "4432") → check again', () => {
    const t = 'my pin is 44 32 ok';
    expect(isSafeDeletion(t, t.replace('44 32', '4432'), [])).toBe(false);
  });

  it('deleting a separator between word and number ("pin:4432" → "pin4432") → check again', () => {
    expect(isSafeDeletion('the pin:4432 here', 'the pin4432 here', [])).toBe(false);
  });

  it('cutting a letter out of a word that then becomes a number → check again', () => {
    expect(isSafeDeletion('pin 44a32 here', 'pin 4432 here', [])).toBe(false);
  });

  it('cutting the end of a word → check again', () => {
    expect(isSafeDeletion('code 4432x here', 'code 4432 here', [])).toBe(false);
  });

  it('two separate deletions since the last check → check again', () => {
    expect(isSafeDeletion('one two three four five', 'one three five', [])).toBe(false);
  });

  it('deleting a whole line → safe', () => {
    const t = 'first line here\nsecond line here\nthird line';
    expect(isSafeDeletion(t, t.replace('second line here\n', ''), [])).toBe(true);
  });

  it('deleting a space or punctuation between two non-words never joins words', () => {
    expect(isSafeDeletion('end.  Next', 'end. Next', [])).toBe(true);
  });

  it('deleting everything → safe (nothing left to check)', () => {
    expect(isSafeDeletion('some words here', '', [])).toBe(true);
  });

  it('typing or pasting is never "safe deletion"', () => {
    expect(isSafeDeletion('abc', 'abc def', [])).toBe(false);
    expect(isSafeDeletion('abc def', 'abc xyz', [])).toBe(false);
  });
});
