import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk';

describe('chunkText', () => {
  it('returns short text unchanged', () => {
    expect(chunkText('hello world', 100)).toEqual(['hello world']);
  });

  it('never exceeds the limit and loses no text', () => {
    const text = 'Sentence number one. '.repeat(500);
    const chunks = chunkText(text, 1000);
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    expect(chunks.join('')).toBe(text);
  });

  it('prefers paragraph boundaries', () => {
    const text = `${'a'.repeat(700)}\n\n${'b'.repeat(700)}`;
    const [first] = chunkText(text, 1000);
    expect(first?.endsWith('\n\n')).toBe(true);
  });

  it('hard-splits text with no boundaries', () => {
    expect(chunkText('x'.repeat(2500), 1000).map((c) => c.length)).toEqual([1000, 1000, 500]);
  });
});
