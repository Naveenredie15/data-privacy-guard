import { RULE_DETECTORS, type RuleDetector } from './detectors';
import { typeFromLabel } from './label-type';
import {
  DETECTOR_GROUPS,
  type DetectorGroup,
  ENTITY_INFO,
  type EntityType,
  type Finding,
  type FindingSource,
  isEntityType,
} from './types';

export interface ScanOptions {
  /** Groups to run. Defaults to all groups. */
  groups?: ReadonlySet<DetectorGroup>;
  /** Override the detector list (tests, custom builds). */
  detectors?: readonly RuleDetector[];
}

const ALL_GROUPS: ReadonlySet<DetectorGroup> = new Set(DETECTOR_GROUPS);

/**
 * Runs all enabled rule detectors over `text`. Synchronous and fast enough to
 * run on every input event. Returns non-overlapping findings sorted by offset.
 */
export function scanWithRules(text: string, options: ScanOptions = {}): Finding[] {
  const groups = options.groups ?? ALL_GROUPS;
  const detectors = options.detectors ?? RULE_DETECTORS;
  const found: Finding[] = [];

  for (const det of detectors) {
    if (!groups.has(det.group)) continue;
    // Clone so concurrent scans never share `lastIndex` state.
    const re = new RegExp(det.pattern.source, det.pattern.flags);
    for (const match of text.matchAll(re)) {
      const value = det.captureGroup ? match[det.captureGroup] : match[0];
      if (!value) continue;
      const start = det.captureGroup ? match.index + match[0].indexOf(value) : match.index;
      if (det.validate && !det.validate(value, { text, start })) continue;
      found.push({
        type: det.type,
        group: det.group,
        start,
        end: start + value.length,
        value,
        source: 'rule',
        reason: det.reason,
      });
    }
  }
  return resolveOverlaps(found);
}

/**
 * Keeps the first finding of any overlapping set (input order = priority) and
 * returns the survivors sorted by start offset.
 */
export function resolveOverlaps(findings: readonly Finding[]): Finding[] {
  const kept: Finding[] = [];
  for (const f of findings) {
    if (!kept.some((k) => overlaps(f, k))) kept.push(f);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function overlaps(a: { start: number; end: number }, b: { start: number; end: number }) {
  return a.start < b.end && b.start < a.end;
}

/** Raw item as returned by the on-device model, before verification. */
export interface AiCandidate {
  /** Optional: when missing, the type is worked out from `label`. */
  type?: string;
  text: string;
  reason?: string;
  /** The model's own short name for the item, e.g. "ATM PIN". */
  label?: string;
}

const PLACEHOLDER_ONLY = /^\[[A-Z_]+_\d+\]$/;

/**
 * Turns model output into verified findings. The model is not trusted: every
 * item must appear verbatim in `text`, have a known type, and not overlap a
 * finding we already have (rules win). Hallucinated items are dropped.
 */
export function verifyAiCandidates(
  text: string,
  candidates: readonly AiCandidate[],
  existing: readonly Finding[],
  groups: ReadonlySet<DetectorGroup> = ALL_GROUPS,
  source: Exclude<FindingSource, 'rule'> = 'on_device_ai',
): Finding[] {
  const accepted: Finding[] = [...existing];
  const out: Finding[] = [];
  for (const c of candidates) {
    const given = isEntityType(c.type) ? c.type : undefined;
    if (c.type !== undefined && !given) continue; // a type we don't know
    if (!given && !c.label) continue;
    const type = fixAiType(given ?? typeFromLabel(c.label ?? ''), c.text.trim());
    const { group, label } = ENTITY_INFO[type];
    if (!groups.has(group)) continue;
    const needle = c.text.trim();
    if (needle.length < 2 || needle.length > 300 || PLACEHOLDER_ONLY.test(needle)) continue;

    let from = 0;
    for (;;) {
      const start = text.indexOf(needle, from);
      if (start === -1) break;
      from = start + needle.length;
      const finding: Finding = {
        type,
        group,
        start,
        end: start + needle.length,
        value: needle,
        source,
        reason: sanitizeReason(c.reason, needle) || `Looks like a ${label.toLowerCase()}`,
      };
      const aiLabel = sanitizeLabel(c.label, needle);
      if (aiLabel) {
        finding.label = aiLabel;
        // The label ("ATM PIN") already says what it is; no extra reason line.
        if (!c.reason) finding.reason = '';
      }
      if (accepted.some((k) => overlaps(k, finding))) continue;
      accepted.push(finding);
      out.push(finding);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Nano has to pick one of a few types, so it sometimes calls an ID code an
 * "address". A single token with digits is never an address.
 */
function fixAiType(type: EntityType, text: string): EntityType {
  if (type === 'ADDRESS' && !/\s/.test(text) && /\d/.test(text)) return 'ID_NUMBER';
  return type;
}

/**
 * The model's label is shown in the UI and used in placeholders ([ATM_PIN_1]).
 * Letters only (no digits, so it can't carry a number), 2–4 words, never the value.
 */
export function sanitizeLabel(label: string | undefined, value: string): string | undefined {
  if (!label) return undefined;
  const clean = label
    .replace(/[^\p{L} /-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  const words = clean.split(' ').filter(Boolean);
  if (clean.length < 2 || words.length > 5) return undefined;
  // Letter-only values (a password like "sunshine") could leak through the label.
  const v = value.toLowerCase();
  if (v.length >= 3 && clean.toLowerCase().includes(v)) return undefined;
  if (words.some((w) => w.length >= 4 && v.includes(w.toLowerCase()))) return undefined;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** Model reasons are shown in the UI; make sure they never echo the value. */
function sanitizeReason(reason: string | undefined, value: string): string {
  if (!reason) return '';
  const r = reason.replaceAll(value, '…').trim();
  return r.length > 140 ? `${r.slice(0, 139)}…` : r;
}
