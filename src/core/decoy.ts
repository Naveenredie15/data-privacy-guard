/**
 * Decoy text for cloud AI checks: "the cloud sees the shape, never the secret".
 *
 * Before any cloud call, the text is rewritten on-device so it keeps its shape
 * and context but none of its values:
 * - Any token with a digit or "@" (account/card numbers, PINs, codes, emails):
 *   every digit → a random digit, every letter → a random letter of the same case.
 * - Capitalised words (possible names, places): a fake word of the same length,
 *   the same fake every time the word repeats.
 * - Ordinary lowercase words, short acronyms (SBI, ATM), and placeholders like
 *   [PAN] are kept, so the cloud model still understands the sentence.
 *
 * Every replacement has the same length as the original, so a span the cloud
 * marks in the decoy sits at the same offsets in the real text.
 */

export interface Decoy {
  text: string;
  /** Real text for a span the cloud found in the decoy, at every place it occurs. */
  originalsOf(decoySpan: string): string[];
}

export type RandomInt = (maxExclusive: number) => number;

/** Unpredictable by default, so a decoy can't be reversed. */
export const secureRandomInt: RandomInt = (max) => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] ?? 0) % max;
};

const TOKEN = /\[[A-Z_]+(?:_\d+)?\]|[\p{L}\p{N}@._+-]+/gu;
const PLACEHOLDER = /^\[[A-Z_]+(?:_\d+)?\]$/;

/** Capitalised words that carry meaning but never identify anyone. */
const KEEP_WORDS = new Set(
  (
    'I A An The My Me We Our Your You He She They It This That These Those Hi Hello Dear Please ' +
    'Thanks Thank Can Could Would Should Will What Why How When Where Who Which Is Are Was Were ' +
    'Do Does Did Send Pay Transfer Ask Tell Write Draft Help Check And Or But If So Also Not No ' +
    'Yes Ok Okay Mr Mrs Ms Dr Sir Madam Monday Tuesday Wednesday Thursday Friday Saturday Sunday ' +
    'January February March April May June July August September October November December'
  ).split(' '),
);

const CONSONANTS = 'bdfgkmnprstvl';
const VOWELS = 'aeiou';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';

export function makeDecoy(text: string, rand: RandomInt = secureRandomInt): Decoy {
  const fakes = new Map<string, string>();
  const used = new Set<string>();

  const fakeWord = (word: string): string => {
    const hit = fakes.get(word);
    if (hit) return hit;
    let fake = '';
    for (let tries = 0; tries < 20; tries++) {
      fake = pseudoWord(word.length, rand);
      if (fake !== word && !used.has(fake)) break;
    }
    // Keep the case pattern (Meera → Rasoi, MEERA → RASOI).
    fake = [...fake]
      .map((ch, i) => (word[i] === word[i]?.toUpperCase() ? ch.toUpperCase() : ch))
      .join('');
    fakes.set(word, fake);
    used.add(fake);
    return fake;
  };

  const decoyText = text.replace(TOKEN, (tok) => {
    if (PLACEHOLDER.test(tok)) return tok;
    if (/[\d@]/.test(tok)) return scramble(tok, rand);
    if (!/^\p{Lu}/u.test(tok)) return tok;
    if (KEEP_WORDS.has(tok)) return tok;
    if (/^\p{Lu}{2,5}$/u.test(tok)) return tok; // acronyms: SBI, ATM, HDFC
    if (!/^\p{L}+$/u.test(tok)) return scramble(tok, rand);
    return fakeWord(tok);
  });

  return {
    text: decoyText,
    originalsOf(span) {
      const out: string[] = [];
      if (!span) return out;
      for (let from = 0; ; ) {
        const at = decoyText.indexOf(span, from);
        if (at === -1) break;
        out.push(text.slice(at, at + span.length));
        from = at + span.length;
      }
      return [...new Set(out)];
    },
  };
}

function scramble(tok: string, rand: RandomInt): string {
  return [...tok]
    .map((ch) => {
      if (/\d/.test(ch)) return String(rand(10));
      if (/[a-z]/.test(ch)) return LOWER[rand(26)];
      if (/[A-Z]/.test(ch)) return LOWER[rand(26)]?.toUpperCase();
      if (/\p{L}/u.test(ch)) return LOWER[rand(26)];
      return ch;
    })
    .join('');
}

function pseudoWord(length: number, rand: RandomInt): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    const set = i % 2 === 0 ? CONSONANTS : VOWELS;
    out += set[rand(set.length)];
  }
  return out;
}
