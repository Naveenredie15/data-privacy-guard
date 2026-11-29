import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  type AiDetectResult,
  type LedgerCounter,
  type LedgerUpdate,
  onMessage,
  sendMessage,
} from '@/lib/messaging';
import { findTier1Site, hostnameOfPattern, TIER1_MATCHES } from '@/lib/sites';
import { eventsItem, ledgerItem, MAX_EVENTS, type PrivacyEvent, settingsItem } from '@/lib/storage';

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

  // All messages must come from our own extension (content scripts or pages).
  const fromSelf = (sender: Browser.runtime.MessageSender) => sender.id === browser.runtime.id;

  onMessage('detectContext', async ({ data, sender }): Promise<AiDetectResult> => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    const { aiMode = 'on_device' } = await settingsItem.getValue();
    const result = await callOffscreen(() =>
      sendMessage('offscreenDetect', { text: data.text, mode: aiMode }),
    );
    if (result.ok)
      await bumpLedger(result.source === 'in_cloud' ? { cloudScans: 1 } : { onDeviceScans: 1 });
    return result;
  });

  onMessage('getAiStatus', ({ sender }) => {
    if (!fromSelf(sender)) return { state: 'unavailable', reason: 'unknown sender' };
    return callOffscreen(() => sendMessage('offscreenStatus'));
  });

  onMessage('getModelMemory', async ({ sender }) => {
    if (!fromSelf(sender) || !(await hasOffscreen())) return { loaded: false };
    // The page also runs cloud calls; it only holds GBs once Nano has been used.
    const nanoUsed = await sendMessage('offscreenNanoUsed').catch(() => false);
    if (!nanoUsed) return { loaded: false };
    const { offscreenLastUse } = (await browser.storage.session.get('offscreenLastUse')) as {
      offscreenLastUse?: number;
    };
    return { loaded: true, lastUse: offscreenLastUse };
  });

  onMessage('unloadModel', async ({ sender }) => {
    if (fromSelf(sender)) await closeOffscreen();
  });

  onMessage('explainRisk', async ({ data, sender }) => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    // Cloud mode: never load Nano, so explain runs in the cloud only (no fallback).
    const { aiMode } = await settingsItem.getValue();
    const route = aiMode === 'cloud' ? 'cloud_only' : 'device_first';
    return callOffscreen(() => sendMessage('offscreenExplain', { type: data.type, route }));
  });

  onMessage('recordLedger', ({ data, sender }) => {
    if (fromSelf(sender)) return recordEvent(data);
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
