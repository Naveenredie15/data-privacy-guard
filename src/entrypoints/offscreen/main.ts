/**
 * Offscreen document: hosts Gemini Nano via Firebase AI Logic.
 *
 * Why here: the Prompt API is only exposed to window contexts, not to the
 * extension service worker. The background creates this document on demand
 * and closes it when idle.
 */
import { explainRisk } from '@/lib/ai/assist';
import { detectContext } from '@/lib/ai/detect';
import { errorMessage, readAiStatus, wasNanoUsed } from '@/lib/ai/status';
import { onMessage } from '@/lib/messaging';

onMessage('offscreenDetect', ({ data }) => detectContext(data.text, data.mode));

onMessage('offscreenStatus', () => readAiStatus());

onMessage('offscreenNanoUsed', () => wasNanoUsed());

onMessage('offscreenExplain', async ({ data }) => {
  try {
    const res = await explainRisk(data.type, data.route);
    return { ok: true as const, ...res };
  } catch (error) {
    return { ok: false as const, reason: errorMessage(error) };
  }
});
