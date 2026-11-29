import { storage } from 'wxt/utils/storage';
import { DETECTOR_GROUPS, type DetectorGroup, type EntityType } from '@/core/types';

/**
 * Persistent state. Privacy rule: nothing here may contain a sensitive value.
 * Only settings, counts and entity *types* are stored.
 */

export interface Settings {
  enabled: boolean;
  groups: Record<DetectorGroup, boolean>;
  /** Tier 2 origin match patterns the user turned on, e.g. `https://github.com/*`. */
  tier2Sites: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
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
  /** Cloud calls refused because the text still contained raw values. */
  cloudCallsBlocked: number;
  since: number;
}

export const EMPTY_LEDGER: Ledger = {
  itemsDetected: 0,
  itemsMasked: 0,
  onDeviceScans: 0,
  cloudCalls: 0,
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
