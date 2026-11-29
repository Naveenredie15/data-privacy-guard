import { fetchAndActivate, getRemoteConfig, getValue, isSupported } from 'firebase/remote-config';
import { DEFAULT_LIMITS, type Limits } from '@/lib/ai/router';
// Type only: this runs in the offscreen page, which has no chrome.storage.
import type { Tuning } from '@/lib/storage';
import { getFirebaseApp } from './firebase';

/** Cloud model for hybrid calls (Firebase's hybrid default). Remote Config key: `cloud_model`. */
export const DEFAULT_CLOUD_MODEL = 'gemini-3.5-flash-lite';

/** Remote Config keys → in-app defaults. Used when the console has no value (or we're offline). */
const DEFAULTS = {
  cloud_model: DEFAULT_CLOUD_MODEL,
  cpu_busy_pct: DEFAULT_LIMITS.cpuBusyPct,
  load_free_gb: DEFAULT_LIMITS.loadFreeGb,
  give_way_free_gb: DEFAULT_LIMITS.giveWayFreeGb,
  long_text_chunks: DEFAULT_LIMITS.longTextChunks,
};

const FETCH_INTERVAL_MS = 60 * 60_000;

let cloudModel = DEFAULT_CLOUD_MODEL;

/** The cloud model name for this page: Remote Config's value once fetched, else the default. */
export const cloudModelName = (): string => cloudModel;

/** Keeps a number only if it is sane; a typo in the console must not break the switch. */
function num(raw: number, fallback: number, min: number, max: number): number {
  return Number.isFinite(raw) && raw >= min && raw <= max ? raw : fallback;
}

/**
 * Fetches Firebase Remote Config (at most hourly) and returns the values for the
 * background's smart switch; callers save them (`fetchedAt` set = fetched). Lets us swap the cloud model or retune thresholds
 * without shipping a new extension version. Holds no user data.
 * Never throws: on any failure the in-app defaults stay in force.
 */
export async function syncRemoteConfig(): Promise<Tuning> {
  const fallback: Tuning = {
    limits: DEFAULT_LIMITS,
    cloudModel: DEFAULT_CLOUD_MODEL,
    source: 'default',
  };
  const app = getFirebaseApp();
  if (!app || !(await isSupported().catch(() => false))) return fallback;
  try {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = FETCH_INTERVAL_MS;
    rc.defaultConfig = DEFAULTS;
    await fetchAndActivate(rc);
    const limits: Limits = {
      cpuBusyPct: num(getValue(rc, 'cpu_busy_pct').asNumber(), DEFAULTS.cpu_busy_pct, 30, 100),
      loadFreeGb: num(getValue(rc, 'load_free_gb').asNumber(), DEFAULTS.load_free_gb, 0.5, 64),
      giveWayFreeGb: num(
        getValue(rc, 'give_way_free_gb').asNumber(),
        DEFAULTS.give_way_free_gb,
        0.1,
        16,
      ),
      longTextChunks: num(
        getValue(rc, 'long_text_chunks').asNumber(),
        DEFAULTS.long_text_chunks,
        1,
        8,
      ),
    };
    const model = getValue(rc, 'cloud_model').asString().trim();
    cloudModel = /^[\w.-]{3,64}$/.test(model) ? model : DEFAULT_CLOUD_MODEL;
    const remote = [
      'cloud_model',
      'cpu_busy_pct',
      'load_free_gb',
      'give_way_free_gb',
      'long_text_chunks',
    ].some((k) => getValue(rc, k).getSource() === 'remote');
    const tuning: Tuning = {
      limits,
      cloudModel,
      source: remote ? 'remote' : 'default',
      fetchedAt: Date.now(),
    };
    return tuning;
  } catch {
    return fallback;
  }
}
