import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { type AiDetectResult, type LedgerUpdate, onMessage, sendMessage } from '@/lib/messaging';
import { TIER1_MATCHES } from '@/lib/sites';
import { eventsItem, ledgerItem, MAX_EVENTS, type PrivacyEvent, settingsItem } from '@/lib/storage';

const OFFSCREEN_PATH = '/offscreen.html';
const OFFSCREEN_IDLE_MS = 5 * 60_000;
const TIER2_SCRIPT_ID = 'dpg-tier2';
const CONTENT_SCRIPT_FILE = 'content-scripts/content.js';

export default defineBackground(() => {
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // All messages must come from our own extension (content scripts or pages).
  const fromSelf = (sender: Browser.runtime.MessageSender) => sender.id === browser.runtime.id;

  onMessage('detectContext', async ({ data, sender }): Promise<AiDetectResult> => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    const result = await callOffscreen(() => sendMessage('offscreenDetect', data));
    if (result.ok) await bumpLedger({ onDeviceScans: 1 });
    return result;
  });

  onMessage('getAiStatus', ({ sender }) => {
    if (!fromSelf(sender)) return { state: 'unavailable', reason: 'unknown sender' };
    return callOffscreen(() => sendMessage('offscreenStatus'));
  });

  onMessage('explainRisk', ({ data, sender }) => {
    if (!fromSelf(sender)) return { ok: false, reason: 'unknown sender' };
    return callOffscreen(() => sendMessage('offscreenExplain', data));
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

  // Tier 2: keep runtime content-script registration in sync with settings + permissions.
  void syncTier2();
  settingsItem.watch(() => void syncTier2());
  browser.permissions.onRemoved.addListener(() => void syncTier2());
});

// --- offscreen document lifecycle ----------------------------------------

let creating: Promise<void> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

async function ensureOffscreen(): Promise<void> {
  const url = browser.runtime.getURL(OFFSCREEN_PATH);
  const existing = await browser.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [url],
  });
  if (existing.length > 0) return;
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
}

function touchOffscreen() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    void browser.offscreen.closeDocument().catch(() => undefined);
  }, OFFSCREEN_IDLE_MS);
}

async function callOffscreen<T>(call: () => Promise<T>): Promise<T> {
  await ensureOffscreen();
  touchOffscreen();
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

function bumpLedger(
  delta: Partial<Record<'onDeviceScans' | 'cloudCalls' | 'cloudCallsBlocked', number>>,
) {
  return serial(async () => {
    const l = await ledgerItem.getValue();
    await ledgerItem.setValue({
      ...l,
      since: l.since || Date.now(),
      onDeviceScans: l.onDeviceScans + (delta.onDeviceScans ?? 0),
      cloudCalls: l.cloudCalls + (delta.cloudCalls ?? 0),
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
