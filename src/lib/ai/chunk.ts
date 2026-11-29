/**
 * Splits text into chunks of at most `maxChars`, preferring paragraph, then
 * sentence, then word boundaries. Gemini Nano takes at most 9,216 tokens per
 * prompt including the system prompt, so we stay well under that.
 */
export function chunkText(text: string, maxChars = 3000): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    const cut =
      lastBoundary(window, /\n\s*\n/g) ??
      lastBoundary(window, /[.!?]\s/g) ??
      lastBoundary(window, /\s/g) ??
      maxChars;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.trim()) chunks.push(rest);
  return chunks.filter((c) => c.trim().length > 0);
}

function lastBoundary(window: string, re: RegExp): number | undefined {
  let last: number | undefined;
  for (const m of window.matchAll(re)) {
    const end = m.index + m[0].length;
    if (end >= window.length * 0.5) last = end;
  }
  return last;
}
