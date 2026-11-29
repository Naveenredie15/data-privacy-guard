import { RULE_DETECTORS, type RuleDetector } from './detectors';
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
  type: string;
  text: string;
  reason?: string;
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
    if (!isEntityType(c.type)) continue;
    const type = fixAiType(c.type, c.text.trim());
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
      if (accepted.some((k) => overlaps(k, finding))) continue;
      accepted.push(finding);
      out.push(finding);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Nano has to pick one of a few types, so it sometimes calls an ID code a
 * "name" or "address". A single token with digits is never a name or address.
 */
function fixAiType(type: EntityType, text: string): EntityType {
  if ((type === 'PERSON_NAME' || type === 'ADDRESS') && !/\s/.test(text) && /\d/.test(text))
    return 'ID_NUMBER';
  return type;
}

/** Model reasons are shown in the UI; make sure they never echo the value. */
function sanitizeReason(reason: string | undefined, value: string): string {
  if (!reason) return '';
  const r = reason.replaceAll(value, '…').trim();
  return r.length > 140 ? `${r.slice(0, 139)}…` : r;
}
