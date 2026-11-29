import type { AiStatus, InferenceOrigin } from '@/lib/messaging';

/**
 * Hybrid mode's smart switch. Before each AI check it decides whether running
 * Gemini Nano now is safe for the device, or whether the cloud should check a
 * decoy copy instead. Pure: the background reads the signals and passes them in.
 */

/** System load read by the background (chrome.system.cpu / chrome.system.memory). */
export interface DeviceLoad {
  /** Busy CPU across all cores, 0–100, over a short sample. */
  cpuPct: number;
  /** RAM the OS can hand out now (chrome.system.memory availableCapacity), in GB. */
  freeMemGb: number;
  totalMemGb: number;
  online: boolean;
}

export interface RouteInput {
  nano: AiStatus['state'];
  /** Nano is already in memory: using it costs no extra RAM. */
  nanoLoaded: boolean;
  load: DeviceLoad;
  /** Set while Nano is backed off because the user's apps needed the device. */
  yielded?: { reason: string };
  /** How many Nano-sized chunks the text needs (Nano runs them one at a time). */
  chunks?: number;
  /** Thresholds; Remote Config can tune them. Defaults below. */
  limits?: Limits;
}

export interface RouteDecision {
  /** `rules_only`: no AI check this time (offline and the device has no memory to spare). */
  where: InferenceOrigin | 'rules_only';
  /** Short, user-facing reason. Never contains user text. */
  reason: string;
}

/*
 * Thresholds, from published sources (see README → Hybrid smart switch):
 * - CPU: Microsoft rates % Processor Time 0–50 healthy, 50–80 warning, 80+
 *   sustained a bottleneck (learn.microsoft.com, high-CPU troubleshooting).
 * - Memory: Chromium itself signals moderate memory pressure at 1000 MB free
 *   and critical at 400 MB (system_memory_pressure_evaluator_win.cc).
 *   Gemini Nano needs about 4 GB (Chrome's stated GPU-memory requirement; the
 *   model is ~2–4 GB), so loading it needs that much free.
 */
/** CPU at or above this is a bottleneck: don't add Nano; free it if sustained. */
export const CPU_BUSY_PCT = 80;
/** Free RAM needed to load Nano without squeezing the user's apps. */
export const LOAD_FREE_GB = 4;
/** Free RAM at or below this is Chromium's moderate pressure: free Nano now. */
export const GIVE_WAY_FREE_GB = 1;
/** After giving way, Nano comes back only when CPU is healthy again… */
export const CPU_RESUME_PCT = 50;
/** …held this long, so the model doesn't load and unload over and over. */
export const RESUME_HOLD_MS = 60_000;
/** CPU must be busy on this many samples in a row before Nano is freed (one spike is fine). */
export const CPU_STRIKES = 2;
/** Texts this many chunks long or more go to the cloud: Nano would take several seconds per chunk. */
export const LONG_TEXT_CHUNKS = 3;

/** The switch's thresholds. Defaults are the constants above; Firebase Remote Config can override them. */
export interface Limits {
  cpuBusyPct: number;
  loadFreeGb: number;
  giveWayFreeGb: number;
  longTextChunks: number;
}

export const DEFAULT_LIMITS: Limits = {
  cpuBusyPct: CPU_BUSY_PCT,
  loadFreeGb: LOAD_FREE_GB,
  giveWayFreeGb: GIVE_WAY_FREE_GB,
  longTextChunks: LONG_TEXT_CHUNKS,
};

const gb = (n: number) => `${n.toFixed(1)} GB`;

/** Share of RAM in use, 0–100. */
export function memUsedPct(load: DeviceLoad): number {
  if (load.totalMemGb <= 0) return 0;
  return Math.min(100, Math.max(0, (1 - load.freeMemGb / load.totalMemGb) * 100));
}

export function decideRoute(input: RouteInput): RouteDecision {
  const { nano, nanoLoaded, load } = input;
  const lim = input.limits ?? DEFAULT_LIMITS;

  if (nano !== 'ready') {
    const why =
      nano === 'needs-download'
        ? 'on-device model not downloaded'
        : nano === 'downloading'
          ? 'on-device model still downloading'
          : 'on-device model unavailable';
    return { where: 'in_cloud', reason: why };
  }
  // No network: on-device is the only option — unless the user's apps need the memory.
  if (!load.online) {
    if (load.freeMemGb <= lim.giveWayFreeGb && !nanoLoaded) {
      return {
        where: 'rules_only',
        reason: `offline and memory pressure (${gb(load.freeMemGb)} free) — rules only`,
      };
    }
    return { where: 'on_device', reason: 'offline' };
  }

  if (input.yielded) {
    return { where: 'in_cloud', reason: `gave way to your apps (${input.yielded.reason})` };
  }
  if (load.cpuPct >= lim.cpuBusyPct) {
    return { where: 'in_cloud', reason: `CPU busy (${Math.round(load.cpuPct)}%)` };
  }
  // Your apps come first: memory pressure means cloud even if Nano is loaded (the watchdog frees it).
  if (load.freeMemGb <= lim.giveWayFreeGb) {
    return { where: 'in_cloud', reason: `memory pressure (${gb(load.freeMemGb)} free)` };
  }
  if ((input.chunks ?? 1) >= lim.longTextChunks) {
    return { where: 'in_cloud', reason: `long text (${input.chunks} parts) — faster in the cloud` };
  }
  if (nanoLoaded) return { where: 'on_device', reason: 'model already in memory' };
  if (load.freeMemGb < lim.loadFreeGb) {
    return {
      where: 'in_cloud',
      reason: `not enough free memory to load the model (${gb(load.freeMemGb)} free, needs ${lim.loadFreeGb} GB)`,
    };
  }
  return {
    where: 'on_device',
    reason: `device has room (CPU ${Math.round(load.cpuPct)}%, ${gb(load.freeMemGb)} free)`,
  };
}

/**
 * Watchdog state, kept by the background between samples. While `yielded` is
 * set, Nano stays unloaded and checks go to the cloud.
 */
export interface Pressure {
  cpuStrikes: number;
  /** Time of the last load sample counted, so one cached sample isn't counted twice. */
  lastSampleAt?: number;
  yielded?: { reason: string; at: number; calmSince?: number };
}

export const CALM: Pressure = { cpuStrikes: 0 };

/**
 * One watchdog step. `overloaded` means: free Nano now (if it is loaded),
 * because the user's other apps need the memory or CPU.
 */
export function pressureStep(
  prev: Pressure,
  load: DeviceLoad,
  sampleAt: number,
  lim: Limits = DEFAULT_LIMITS,
): { next: Pressure; overloaded: boolean } {
  if (prev.lastSampleAt === sampleAt) return { next: prev, overloaded: false };
  const cpuStrikes = load.cpuPct >= lim.cpuBusyPct ? prev.cpuStrikes + 1 : 0;
  const reason =
    load.freeMemGb <= lim.giveWayFreeGb
      ? `memory pressure, ${gb(load.freeMemGb)} free`
      : cpuStrikes >= CPU_STRIKES
        ? `CPU ${Math.round(load.cpuPct)}% busy`
        : null;
  if (reason) {
    return {
      next: { cpuStrikes, lastSampleAt: sampleAt, yielded: { reason, at: sampleAt } },
      overloaded: true,
    };
  }
  let yielded = prev.yielded;
  if (yielded) {
    // Room to load the model again, and a healthy CPU.
    const calm = load.freeMemGb >= lim.loadFreeGb && load.cpuPct < CPU_RESUME_PCT;
    if (!calm) yielded = { reason: yielded.reason, at: yielded.at };
    else {
      const calmSince = yielded.calmSince ?? sampleAt;
      yielded = sampleAt - calmSince >= RESUME_HOLD_MS ? undefined : { ...yielded, calmSince };
    }
  }
  return { next: { cpuStrikes, lastSampleAt: sampleAt, yielded }, overloaded: false };
}

/** Busy CPU % between two `chrome.system.cpu.getInfo()` samples. */
export function cpuBusyPct(
  before: readonly { usage: { idle: number; total: number } }[],
  after: readonly { usage: { idle: number; total: number } }[],
): number {
  let idle = 0;
  let total = 0;
  after.forEach((p, i) => {
    const b = before[i];
    if (!b) return;
    idle += p.usage.idle - b.usage.idle;
    total += p.usage.total - b.usage.total;
  });
  return total > 0 ? Math.min(100, Math.max(0, (1 - idle / total) * 100)) : 0;
}
