import { storage } from 'wxt/utils/storage';
import { DETECTOR_GROUPS, type DetectorGroup, type EntityType } from '@/core/types';

/**
 * Persistent state. Privacy rule: nothing here may contain a sensitive value.
 * Only settings, counts and entity *types* are stored.
 */

/**
 * Where the AI context check runs. It sees the user's text with IDs, cards and
 * keys already replaced by placeholders (rules run first, always on-device).
 * - on_device: Gemini Nano only; if missing, rules only (default, most private).
 * - hybrid: Nano when available, else the cloud model.
 * - cloud: always the cloud model; Nano is never loaded (saves memory).
 */
export type AiMode = 'on_device' | 'hybrid' | 'cloud';

export interface Settings {
  enabled: boolean;
  /** Missing in settings saved before this option existed → `on_device`. */
  aiMode?: AiMode;
  groups: Record<DetectorGroup, boolean>;
  /** Tier 2 origin match patterns the user turned on, e.g. `https://github.com/*`. */
  tier2Sites: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  aiMode: 'on_device',
  groups: Object.fromEntries(DETECTOR_GROUPS.map((g) => [g, true])) as Record<
    DetectorGroup,
    boolean
  >,
  tier2Sites: [],
};

export const settingsItem = storage.defineItem<Settings>('local:settings', {
  fallback: DEFAULT_SETTINGS,
  version: 1,
});

export function enabledGroups(settings: Settings): Set<DetectorGroup> {
  return new Set(DETECTOR_GROUPS.filter((g) => settings.groups[g] !== false));
}

export interface Ledger {
  itemsDetected: number;
  itemsMasked: number;
  onDeviceScans: number;
  /** Cloud calls made (always with already-masked text). */
  cloudCalls: number;
  /**
   * Context checks run by the cloud model (hybrid/cloud mode). These carry the
   * user's text minus rule-detected values, so names or health details can be in it.
   * Optional: ledgers saved before this field existed don't have it.
   */
  cloudScans?: number;
  /** Cloud calls refused because the text still contained raw values. */
  cloudCallsBlocked: number;
  since: number;
}

export const EMPTY_LEDGER: Ledger = {
  itemsDetected: 0,
  itemsMasked: 0,
  onDeviceScans: 0,
  cloudCalls: 0,
  cloudScans: 0,
  cloudCallsBlocked: 0,
  since: 0,
};

export const ledgerItem = storage.defineItem<Ledger>('local:ledger', {
  fallback: EMPTY_LEDGER,
  version: 1,
});

export type PrivacyEventAction = 'detected' | 'masked' | 'restored';

/** A privacy event. Types and site only — never the value. */
export interface PrivacyEvent {
  at: number;
  action: PrivacyEventAction;
  type: EntityType;
  site: string;
  count: number;
}

export const MAX_EVENTS = 50;

export const eventsItem = storage.defineItem<PrivacyEvent[]>('local:events', {
  fallback: [],
  version: 1,
});
