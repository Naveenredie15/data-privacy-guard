/**
 * Offscreen document: hosts Gemini Nano via Firebase AI Logic.
 *
 * Why here: the Prompt API is only exposed to window contexts, not to the
 * extension service worker. The background creates this document on demand
 * and closes it when idle.
 */
import { explainRisk } from '@/lib/ai/assist';
import { detectContext } from '@/lib/ai/detect';
import { syncRemoteConfig } from '@/lib/ai/remote-config';
import { installSessionReuse } from '@/lib/ai/session-reuse';
import { errorMessage, readAiStatus, wasNanoUsed } from '@/lib/ai/status';
import { onMessage, sendMessage } from '@/lib/messaging';

// Before any Firebase model is created (models are made lazily, on the first check).
installSessionReuse();

// Cloud model name and smart-switch thresholds from Firebase Remote Config (hourly at most).
// Offscreen pages have no chrome.storage, so the background saves the result.
void syncRemoteConfig()
  .then((tuning) => (tuning.fetchedAt ? sendMessage('saveTuning', tuning) : undefined))
  .catch(() => undefined);

/** While Nano holds memory, ask the background to check whether the user's apps need it back. */
const PRESSURE_TICK_MS = 10_000;
setInterval(() => {
  if (wasNanoUsed()) void sendMessage('pressureTick').catch(() => undefined);
}, PRESSURE_TICK_MS);

onMessage('offscreenDetect', ({ data }) => detectContext(data.text, data.mode));

onMessage('offscreenStatus', () => readAiStatus());

// Loads Nano with a fixed, harmless prompt: no user text involved.
onMessage('offscreenWarm', () => detectContext('Hello, this is a warm-up check.', 'on_device'));

onMessage('offscreenNanoUsed', () => wasNanoUsed());

onMessage('offscreenExplain', async ({ data }) => {
  try {
    const res = await explainRisk(data.type, data.route, data.label);
    return { ok: true as const, ...res };
  } catch (error) {
    return { ok: false as const, reason: errorMessage(error) };
  }
});
