import type { AiStatus } from '@/lib/messaging';
import { isFirebaseConfigured } from './firebase';

/** Options must match those used for the session, per the Prompt API docs. */
export const LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};

/**
 * Reads on-device model availability. Must run in a window context (side panel
 * or offscreen document) — the Prompt API is not exposed to workers.
 */
export async function readAiStatus(): Promise<AiStatus> {
  if (!isFirebaseConfigured()) return { state: 'not-configured' };
  if (typeof LanguageModel === 'undefined') {
    return {
      state: 'unavailable',
      reason: 'Prompt API not found. Use Chrome 139+ on desktop and enable the Gemini Nano flag.',
    };
  }
  try {
    const availability = await LanguageModel.availability(LANGUAGE_OPTIONS);
    switch (availability) {
      case 'available':
        return { state: 'ready' };
      case 'downloadable':
        return { state: 'needs-download' };
      case 'downloading':
        return { state: 'downloading' };
      default:
        return {
          state: 'unavailable',
          reason: 'This device does not meet Gemini Nano requirements.',
        };
    }
  } catch (error) {
    return { state: 'unavailable', reason: errorMessage(error) };
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
