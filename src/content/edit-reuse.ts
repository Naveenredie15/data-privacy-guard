/**
 * Decides when an edit can reuse the last AI check instead of running a new one.
 *
 * Deleting text can't add new sensitive information, with three exceptions:
 * 1. A word is cut in part ("4432x" → "4432", or 3 letters out of a word): the
 *    changed word could now be a value. → check again.
 * 2. Two words are joined ("44 32" → "4432", "pin:4432" → "pin4432"). → check again.
 * 3. A flagged value is cut in part ("Flat 4B, MG Road, Pune" minus "Pune"): what
 *    is left may still be sensitive, at new offsets. → check again.
 * Removing whole words, or a whole flagged value, is safe.
 */
export interface Span {
  start: number;
  end: number;
}

/** If `next` is `prev` with exactly one contiguous range removed, that range (in `prev`). */
export function singleDeletion(prev: string, next: string): Span | null {
  if (next.length >= prev.length) return null;
  let p = 0;
  while (p < next.length && prev[p] === next[p]) p++;
  let s = 0;
  while (s < next.length - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++;
  if (p + s !== next.length) return null;
  return { start: p, end: prev.length - s };
}

/**
 * Characters that make up one "word" for this purpose. Wide on purpose: emails,
 * keys and IDs keep @ . _ - + / : # inside, so cutting or joining them counts.
 */
const WORD = /[\p{L}\p{N}\p{M}_@.+\-/:#]/u;
const isWord = (s: string, i: number) => i >= 0 && i < s.length && WORD.test(s.charAt(i));

/**
 * True when `next` is `prev` with whole words removed, no words joined, and no
 * flagged value (`flagged`, offsets in `prev`) cut in part.
 */
export function isSafeDeletion(prev: string, next: string, flagged: readonly Span[]): boolean {
  const first = singleDeletion(prev, next);
  if (!first) return false;
  // The same result can come from several positions ("word49 word50 word51" minus
  // " word50" or "word50 "); the diff finds the rightmost. Try each equivalent one.
  for (let d = first; ; d = { start: d.start - 1, end: d.end - 1 }) {
    if (safeAt(prev, next, d, flagged)) return true;
    if (d.start === 0 || prev[d.start - 1] !== prev[d.end - 1]) return false;
  }
}

function safeAt(prev: string, next: string, d: Span, flagged: readonly Span[]): boolean {
  // 1. The deletion starts or ends inside a word: that word changed.
  if (isWord(prev, d.start - 1) && isWord(prev, d.start)) return false;
  if (isWord(prev, d.end - 1) && isWord(prev, d.end)) return false;
  // 2. What's left either side now touches: a new word was formed.
  if (isWord(next, d.start - 1) && isWord(next, d.start)) return false;
  // 3. A flagged value is partly gone.
  for (const f of flagged) {
    const overlaps = d.start < f.end && f.start < d.end;
    const covers = d.start <= f.start && d.end >= f.end;
    if (overlaps && !covers) return false;
  }
  return true;
}
