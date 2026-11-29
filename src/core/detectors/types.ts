import type { DetectorGroup, EntityType } from '../types';

export interface RuleMatchContext {
  /** Full text being scanned. */
  text: string;
  /** Start offset of the reported value in `text`. */
  start: number;
}

/**
 * A deterministic detector. Rules run synchronously on every keystroke, so
 * patterns must be linear-time (no nested quantifiers) and global (`g` flag).
 */
export interface RuleDetector {
  /** Stable id, used in tests and docs. Format: `<group>.<name>`. */
  id: string;
  type: EntityType;
  group: DetectorGroup;
  pattern: RegExp;
  /** Report this capture group instead of the whole match. */
  captureGroup?: number;
  /** Extra check (checksum, nearby words). Return false to drop the match. */
  validate?: (value: string, ctx: RuleMatchContext) => boolean;
  /** Shown to the user. Must not include the value. */
  reason: string;
}

/** True if any of `words` appears within `window` chars before `start`. */
export function hasContextBefore(ctx: RuleMatchContext, words: RegExp, window = 40): boolean {
  return words.test(ctx.text.slice(Math.max(0, ctx.start - window), ctx.start));
}
