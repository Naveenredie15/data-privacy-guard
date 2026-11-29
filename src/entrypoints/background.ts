import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { chunkText } from '@/lib/ai/chunk';
import {
  CALM,
  cpuBusyPct,
  type DeviceLoad,
  decideRoute,
  type Pressure,
  pressureStep,
  type RouteDecision,
} from '@/lib/ai/router';
import {
  type AiDetectResult,
  type AiStatus,
  type AssistRoute,
  type LedgerCounter,
  type LedgerUpdate,
  onMessage,
  type RoutePreview,
  sendMessage,
} from '@/lib/messaging';
import { findTier1Site, hostnameOfPattern, TIER1_MATCHES } from '@/lib/sites';
import {
  type AiMode,
  eventsItem,
  ledgerItem,
  MAX_EVENTS,
  type PrivacyEvent,
  settingsItem,
  tuningItem,
} from '@/lib/storage';

const OFFSCREEN_PATH = '/offscreen.html';
/** Close the model when no protected site is in an active tab for this long. */
const OFFSCREEN_AWAY_MS = 60_000;
/** Close the model when a protected site is open but no AI check has run for this long. */
const OFFSCREEN_IDLE_MS = 5 * 60_000;
const OFFSCREEN_ALARM = 'offscreen-idle';
const TIER2_SCRIPT_ID = 'dpg-tier2';
const CONTENT_SCRIPT_FILE = 'content-scripts/content.js';

export default defineBackground(() => {
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // First install: open the practice chat, so people can try it without a real chatbot.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install')
      void browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') });
  });

  // All messages must come from our own extension (content scripts or pages).
  const fromSelf = (sender: Browser.runtime.MessageSender) => sender.id === browser.runtime.id;

  onMessage('detectContext', async ({ data, sender }): Promise<AiDetectResult> => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    const started = Date.now();
    const res = await detectContextNow(data.text);
    return res.ok ? { ...res, ms: Date.now() - started } : res;
  });

  // Focus on a chat box: load Nano before the first check needs it, if the next check would use it.
  onMessage('prewarm', async ({ sender }) => {
    if (!fromSelf(sender)) return;
    const { aiMode = 'hybrid' } = await settingsItem.getValue();
    if (aiMode === 'cloud' || (await isNanoLoaded())) return;
    const { decision, nano } = await routeNow(false);
    const willUseNano = aiMode === 'on_device' ? nano === 'ready' : decision.where === 'on_device';
    if (willUseNano) await whileChecking(() => callOffscreen(() => sendMessage('offscreenWarm')));
  });

  async function detectContextNow(text: string): Promise<AiDetectResult> {
    const data = { text };
    const { aiMode = 'hybrid' } = await settingsItem.getValue();
    if (aiMode !== 'hybrid') {
      const result = await callOffscreen(() =>
        sendMessage('offscreenDetect', { text: data.text, mode: aiMode }),
      );
      if (result.ok) await countScan(result);
      return result;
    }
    // Hybrid: the smart switch decides per check whether running Nano is safe now.
    const nanoLoaded = await isNanoLoaded();
    const { decision, nano, load } = await routeNow(nanoLoaded, chunkText(data.text).length);
    if (decision.where === 'rules_only') {
      await rememberRoute('rules_only', decision.reason);
      return { ok: false, reason: decision.reason };
    }
    const detect = (mode: AiMode) =>
      whileChecking(() =>
        callOffscreen(() => sendMessage('offscreenDetect', { text: data.text, mode })),
      );
    // 'hybrid' runs Nano and falls back to the cloud if Nano fails at runtime.
    let result = await detect(decision.where === 'on_device' ? 'hybrid' : 'cloud');
    let route = decision.reason;
    if (result.ok && decision.where === 'on_device' && result.source === 'in_cloud') {
      route = 'on-device check failed — cloud checked a decoy';
    }
    // The cloud failed (rate limit, App Check, network): use Nano if it is ready and
    // the user's apps aren't short of memory, rather than dropping the AI check.
    if (
      !result.ok &&
      !result.superseded &&
      decision.where === 'in_cloud' &&
      nano === 'ready' &&
      load.freeMemGb > (await tuningItem.getValue()).limits.giveWayFreeGb
    ) {
      const local = await detect('on_device');
      if (local.ok) {
        result = local;
        route = 'cloud failed — checked on-device instead';
      }
    }
    if (!result.ok) return result;
    await rememberRoute(result.source, route);
    await countScan(result);
    return { ...result, route };
  }

  onMessage('getRoute', async ({ data, sender }): Promise<RoutePreview> => {
    if (!fromSelf(sender)) throw new Error('unknown sender');
    const nanoLoaded = await isNanoLoaded();
    const { load, pressure } = await watchPressure();
    const { lastRoute } = (await browser.storage.session.get('lastRoute')) as {
      lastRoute?: RoutePreview['last'];
    };
    const { limits } = await tuningItem.getValue();
    return {
      decision: decideRoute({
        nano: data.nano,
        nanoLoaded,
        load,
        yielded: pressure.yielded,
        limits,
      }),
      load,
      limits,
      nanoLoaded,
      last: lastRoute,
    };
  });

  // Offscreen page, every 10 s while Nano is loaded: let the watchdog look at the device.
  onMessage('pressureTick', async ({ sender }) => {
    if (fromSelf(sender)) await watchPressure();
  });

  onMessage('getAiStatus', ({ sender }) => {
    if (!fromSelf(sender)) return { state: 'unavailable', reason: 'unknown sender' };
    return callOffscreen(() => sendMessage('offscreenStatus'));
  });

  onMessage('getModelMemory', async ({ sender }) => {
    if (!fromSelf(sender) || !(await isNanoLoaded())) return { loaded: false };
    const { offscreenLastUse } = (await browser.storage.session.get('offscreenLastUse')) as {
      offscreenLastUse?: number;
    };
    return { loaded: true, lastUse: offscreenLastUse };
  });

  onMessage('unloadModel', async ({ sender }) => {
    if (fromSelf(sender)) await closeOffscreen();
  });

  onMessage('loadModel', ({ sender }): Promise<AiDetectResult> | AiDetectResult => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    return callOffscreen(() => sendMessage('offscreenWarm'));
  });

  onMessage('explainRisk', async ({ data, sender }) => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    // Cloud mode: never load Nano, so explain runs in the cloud only (no fallback).
    // Hybrid: follow the smart switch (explain only sends the type name).
    const { aiMode = 'hybrid' } = await settingsItem.getValue();
    let route: AssistRoute = aiMode === 'cloud' ? 'cloud_only' : 'device_first';
    if (
      aiMode === 'hybrid' &&
      (await routeNow(await isNanoLoaded())).decision.where === 'in_cloud'
    ) {
      route = 'cloud_first';
    }
    // Counted as a running check, so the watchdog waits for it before freeing Nano.
    return whileChecking(() =>
      callOffscreen(() =>
        sendMessage('offscreenExplain', { type: data.type, label: data.label, route }),
      ),
    );
  });

  onMessage('recordLedger', ({ data, sender }) => {
    if (fromSelf(sender)) return recordEvent(data);
  });

  onMessage('clearEvents', ({ sender }) => {
    // Through the ledger queue, so an event being written can't bring old ones back.
    if (fromSelf(sender)) return serial(() => eventsItem.setValue([]));
  });

  onMessage('saveTuning', ({ data, sender }) => {
    if (fromSelf(sender)) return tuningItem.setValue(data);
  });

  onMessage('bumpLedger', ({ data, sender }) => {
    if (fromSelf(sender)) return bumpLedger(data);
  });

  onMessage('setFindingCount', ({ data, sender }) => {
    const tabId = sender.tab?.id;
    if (!fromSelf(sender) || tabId === undefined) return;
    void browser.action.setBadgeText({ tabId, text: data.count > 0 ? String(data.count) : '' });
    void browser.action.setBadgeBackgroundColor({ tabId, color: '#e11d48' });
  });

  // The service worker can be killed after ~30 s idle, so idle checks use alarms, not timers.
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === OFFSCREEN_ALARM) void checkOffscreenIdle();
  });

  // Tier 2: keep runtime content-script registration in sync with settings + permissions.
  void syncTier2();
  settingsItem.watch((next, prev) => {
    void syncTier2();
    // Switched to cloud mode: free Gemini Nano right away instead of waiting for the idle timer.
    if (next.aiMode === 'cloud' && prev?.aiMode !== 'cloud') void unloadNanoIfUsed();
  });
  browser.permissions.onRemoved.addListener(() => void syncTier2());
});

// --- hybrid smart switch -----------------------------------------------------

async function countScan(result: Extract<AiDetectResult, { ok: true }>) {
  await bumpLedger(result.source === 'in_cloud' ? { cloudScans: 1 } : { onDeviceScans: 1 });
}

/** True when Gemini Nano is holding memory now (offscreen page open and Nano used). */
async function isNanoLoaded(): Promise<boolean> {
  if (!(await hasOffscreen())) return false;
  // The page also runs cloud calls; it only holds GBs once Nano has been used.
  return sendMessage('offscreenNanoUsed').catch(() => false);
}

/** Decision for a real check: reads Nano state from the offscreen page. */
async function routeNow(
  nanoLoaded: boolean,
  chunks = 1,
): Promise<{ decision: RouteDecision; nano: AiStatus['state']; load: DeviceLoad }> {
  const [status, { load, pressure }] = await Promise.all([
    callOffscreen(() => sendMessage('offscreenStatus')).catch(
      (): AiStatus => ({ state: 'unavailable', reason: 'status check failed' }),
    ),
    watchPressure(),
  ]);
  const { limits } = await tuningItem.getValue();
  const decision = decideRoute({
    nano: status.state,
    nanoLoaded,
    load,
    yielded: pressure.yielded,
    chunks,
    limits,
  });
  return { decision, nano: status.state, load };
}

async function rememberRoute(where: RouteDecision['where'], reason: string) {
  await browser.storage.session.set({ lastRoute: { where, reason, at: Date.now() } });
}

// --- watchdog: the user's apps come first ------------------------------------

let pressureQueue: Promise<unknown> = Promise.resolve();
let checksRunning = 0;
let unloadWhenIdle = false;

/**
 * Reads load and advances the watchdog. If the user's other apps need memory
 * or CPU, Nano is freed (hybrid mode only) and checks go to the cloud until the
 * device has been calm for a minute.
 */
async function watchPressure(): Promise<{ load: DeviceLoad; pressure: Pressure }> {
  const sample = await sampleDeviceLoad();
  const run = pressureQueue.then(async () => {
    const { pressure = CALM } = (await browser.storage.session.get('pressure')) as {
      pressure?: Pressure;
    };
    const { limits } = await tuningItem.getValue();
    const { next, overloaded } = pressureStep(pressure, sample.load, sample.at, limits);
    if (next !== pressure) await browser.storage.session.set({ pressure: next });
    if (overloaded) await giveWay();
    return next;
  });
  pressureQueue = run.catch(() => undefined);
  return { load: sample.load, pressure: await run };
}

async function giveWay() {
  const { aiMode = 'hybrid' } = await settingsItem.getValue();
  // On-device mode has no cloud to fall back to, so it keeps the model.
  if (aiMode !== 'hybrid' || !(await isNanoLoaded())) return;
  // A check that is already running finishes first (a few seconds); then Nano is freed.
  if (checksRunning > 0) unloadWhenIdle = true;
  else await closeOffscreen();
}

async function whileChecking<T>(run: () => Promise<T>): Promise<T> {
  checksRunning++;
  try {
    return await run();
  } finally {
    checksRunning--;
    if (checksRunning === 0 && unloadWhenIdle) {
      unloadWhenIdle = false;
      await closeOffscreen();
    }
  }
}

const CPU_SAMPLE_MS = 250;
const LOAD_CACHE_MS = 3000;
let loadCache: { at: number; load: DeviceLoad } | null = null;

/** System-wide CPU and memory. Extensions can't see other apps' processes, only totals. */
async function sampleDeviceLoad(): Promise<{ at: number; load: DeviceLoad }> {
  if (loadCache && Date.now() - loadCache.at < LOAD_CACHE_MS) return loadCache;
  const [before, memory] = await Promise.all([
    chrome.system.cpu.getInfo(),
    chrome.system.memory.getInfo(),
  ]);
  await new Promise((r) => setTimeout(r, CPU_SAMPLE_MS));
  const after = await chrome.system.cpu.getInfo();
  const GB = 1024 ** 3;
  const load: DeviceLoad = {
    cpuPct: cpuBusyPct(before.processors, after.processors),
    freeMemGb: memory.availableCapacity / GB,
    totalMemGb: memory.capacity / GB,
    online: navigator.onLine,
  };
  loadCache = { at: Date.now(), load };
  return loadCache;
}

// --- offscreen document lifecycle ----------------------------------------

let creating: Promise<void> | null = null;

async function hasOffscreen(): Promise<boolean> {
  const existing = await browser.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [browser.runtime.getURL(OFFSCREEN_PATH)],
  });
  return existing.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      // There is no dedicated reason for on-device AI; the Prompt API needs a DOM window.
      reasons: ['DOM_PARSER'],
      justification: 'Run the on-device Gemini Nano model (Prompt API needs a window context).',
    })
    .finally(() => {
      creating = null;
    });
  await creating;
  // Checks every 30 s (Chrome's minimum), so the model closes 60–90 s after the user leaves.
  await browser.alarms.create(OFFSCREEN_ALARM, { periodInMinutes: 0.5 });
}

/** Timestamps live in session storage so they survive service-worker restarts. */
async function touchOffscreen() {
  const now = Date.now();
  await browser.storage.session.set({ offscreenLastUse: now, offscreenLastOnSite: now });
}

/** True if any window's active tab is a Tier 1 site or an enabled Tier 2 site. */
async function protectedSiteActive(): Promise<boolean> {
  const { tier2Sites } = await settingsItem.getValue();
  const tier2Hosts = new Set(tier2Sites.map(hostnameOfPattern));
  const tabs = await browser.tabs.query({ active: true });
  return tabs.some((tab) => {
    // `url` is only visible for sites we have host permission for, i.e. protected ones.
    if (!tab.url) return false;
    try {
      const { hostname } = new URL(tab.url);
      return findTier1Site(hostname) !== undefined || tier2Hosts.has(hostname);
    } catch {
      return false;
    }
  });
}

async function checkOffscreenIdle() {
  if (!(await hasOffscreen())) {
    await browser.alarms.clear(OFFSCREEN_ALARM);
    return;
  }
  const now = Date.now();
  if (await protectedSiteActive()) await browser.storage.session.set({ offscreenLastOnSite: now });
  const { offscreenLastUse = now, offscreenLastOnSite = now } = (await browser.storage.session.get([
    'offscreenLastUse',
    'offscreenLastOnSite',
  ])) as { offscreenLastUse?: number; offscreenLastOnSite?: number };
  if (
    now - offscreenLastOnSite >= OFFSCREEN_AWAY_MS ||
    now - offscreenLastUse >= OFFSCREEN_IDLE_MS
  ) {
    await closeOffscreen();
  }
}

/** Closes the offscreen page only if it used Nano, so in-flight cloud checks aren't cut off. */
async function unloadNanoIfUsed() {
  if (!(await hasOffscreen())) return;
  const nanoUsed = await sendMessage('offscreenNanoUsed').catch(() => false);
  if (nanoUsed) await closeOffscreen();
}

async function closeOffscreen() {
  await browser.offscreen.closeDocument().catch(() => undefined);
  await browser.alarms.clear(OFFSCREEN_ALARM);
}

async function callOffscreen<T>(call: () => Promise<T>): Promise<T> {
  await touchOffscreen();
  await ensureOffscreen();
  try {
    return await call();
  } catch (error) {
    // The document may still be loading its script; retry once.
    if (String(error).includes('Receiving end does not exist')) {
      await new Promise((r) => setTimeout(r, 150));
      return call();
    }
    throw error;
  }
}

// --- ledger (background is the single writer) -------------------------------

let ledgerQueue: Promise<unknown> = Promise.resolve();

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = ledgerQueue.then(task);
  ledgerQueue = run.catch(() => undefined);
  return run;
}

function bumpLedger(delta: Partial<Record<LedgerCounter, number>>) {
  return serial(async () => {
    const l = await ledgerItem.getValue();
    await ledgerItem.setValue({
      ...l,
      since: l.since || Date.now(),
      onDeviceScans: l.onDeviceScans + (delta.onDeviceScans ?? 0),
      cloudCalls: l.cloudCalls + (delta.cloudCalls ?? 0),
      cloudScans: (l.cloudScans ?? 0) + (delta.cloudScans ?? 0),
      cloudCallsBlocked: l.cloudCallsBlocked + (delta.cloudCallsBlocked ?? 0),
    });
  });
}

function recordEvent(update: LedgerUpdate) {
  return serial(async () => {
    const entries = Object.entries(update.types) as [PrivacyEvent['type'], number][];
    const total = entries.reduce((n, [, c]) => n + c, 0);
    if (total === 0) return;

    const l = await ledgerItem.getValue();
    await ledgerItem.setValue({
      ...l,
      since: l.since || Date.now(),
      itemsDetected: l.itemsDetected + (update.action === 'detected' ? total : 0),
      itemsMasked: l.itemsMasked + (update.action === 'masked' ? total : 0),
    });

    const at = Date.now();
    const fresh: PrivacyEvent[] = entries.map(([type, count]) => ({
      at,
      action: update.action,
      type,
      site: update.site,
      count,
    }));
    const events = await eventsItem.getValue();
    await eventsItem.setValue([...fresh, ...events].slice(0, MAX_EVENTS));
  });
}

// --- Tier 2 registration ------------------------------------------------------

let tier2Queue: Promise<void> = Promise.resolve();

/** Serialised: overlapping unregister/register calls would fail with a duplicate id. */
function syncTier2(): Promise<void> {
  tier2Queue = tier2Queue
    .then(doSyncTier2)
    .catch((error) => console.error('Tier 2 sync failed', error));
  return tier2Queue;
}

async function doSyncTier2() {
  const { tier2Sites } = await settingsItem.getValue();
  const granted = await Promise.all(
    tier2Sites.map(async (origin) =>
      (await browser.permissions.contains({ origins: [origin] })) ? origin : null,
    ),
  );
  const matches = granted.filter((o): o is string => o !== null && !TIER1_MATCHES.includes(o));

  const registered = await browser.scripting.getRegisteredContentScripts({
    ids: [TIER2_SCRIPT_ID],
  });
  if (registered.length > 0) {
    await browser.scripting.unregisterContentScripts({ ids: [TIER2_SCRIPT_ID] });
  }
  if (matches.length === 0) return;
  await browser.scripting.registerContentScripts([
    {
      id: TIER2_SCRIPT_ID,
      js: [CONTENT_SCRIPT_FILE],
      matches,
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]);
}
