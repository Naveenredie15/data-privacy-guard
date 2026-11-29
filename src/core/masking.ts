import type { EntityType, Finding } from './types';

/** Placeholder format: `[AADHAAR_1]`. Kept short so chatbots echo it back intact. */
export const PLACEHOLDER_RE = /\[([A-Z][A-Z_]*?)_(\d{1,4})\]/g;

export interface Replacement {
  start: number;
  end: number;
  placeholder: string;
}

/**
 * Two-way map between real values and placeholders, for one tab.
 *
 * Lives in memory only. It is never written to storage or sent anywhere, so it
 * disappears when the tab closes — by design.
 */
export class PlaceholderVault {
  readonly #byValue = new Map<string, string>();
  readonly #byPlaceholder = new Map<string, { value: string; type: EntityType; label?: string }>();
  readonly #counters = new Map<string, number>();

  /**
   * Returns the placeholder for `value`, creating one if needed. Same value → same placeholder.
   * `label` (AI findings) names it more precisely: "ATM PIN" → `[ATM_PIN_1]`.
   */
  placeholderFor(type: EntityType, value: string, label?: string): string {
    const existing = this.#byValue.get(value);
    if (existing) return existing;
    const name = (label && placeholderName(label)) || type;
    const n = (this.#counters.get(name) ?? 0) + 1;
    this.#counters.set(name, n);
    const placeholder = `[${name}_${n}]`;
    this.#byValue.set(value, placeholder);
    this.#byPlaceholder.set(placeholder, { value, type, label });
    return placeholder;
  }

  lookup(placeholder: string): { value: string; type: EntityType; label?: string } | undefined {
    return this.#byPlaceholder.get(placeholder);
  }

  get size(): number {
    return this.#byPlaceholder.size;
  }

  clear(): void {
    this.#byValue.clear();
    this.#byPlaceholder.clear();
    this.#counters.clear();
  }
}

/** "ATM PIN" → "ATM_PIN". A–Z and _ only, so it matches `PLACEHOLDER_RE`. */
export function placeholderName(label: string): string {
  return label
    .normalize('NFKD')
    .toUpperCase()
    .replace(/[^A-Z]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24)
    .replace(/_+$/, '');
}

/** Plans replacements for `findings`, sorted by start offset. */
export function planReplacements(
  findings: readonly Finding[],
  vault: PlaceholderVault,
): Replacement[] {
  return [...findings]
    .sort((a, b) => a.start - b.start)
    .map((f) => ({
      start: f.start,
      end: f.end,
      placeholder: vault.placeholderFor(f.type, f.value, f.label),
    }));
}

/** Applies replacements to a plain string. Replacements must not overlap. */
export function applyReplacements(text: string, replacements: readonly Replacement[]): string {
  let out = '';
  let cursor = 0;
  for (const r of [...replacements].sort((a, b) => a.start - b.start)) {
    out += text.slice(cursor, r.start) + r.placeholder;
    cursor = r.end;
  }
  return out + text.slice(cursor);
}

export interface PlaceholderMatch {
  start: number;
  end: number;
  placeholder: string;
}

/** Finds placeholders in `text` that the vault knows about. */
export function findKnownPlaceholders(text: string, vault: PlaceholderVault): PlaceholderMatch[] {
  const out: PlaceholderMatch[] = [];
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    if (vault.lookup(m[0]))
      out.push({ start: m.index, end: m.index + m[0].length, placeholder: m[0] });
  }
  return out;
}

/** Partially hides a value for display, e.g. `XXXX XXXX 1234`. */
export function previewValue(value: string): string {
  const v = value.replace(/\s+/g, ' ').trim();
  if (v.length <= 4) return '•'.repeat(v.length);
  const visible = Math.min(4, Math.floor(v.length / 3));
  return `${'•'.repeat(Math.min(v.length - visible, 12))}${v.slice(-visible)}`;
}
