import { InferenceSource } from 'firebase/ai';
import { z } from 'zod';
import type { AiCandidate } from '@/core/engine';
import type { AiDetectResult } from '@/lib/messaging';
import { chunkText } from './chunk';
import { getDetectionModel } from './models';
import { AI_ENTITY_TYPES } from './prompts';
import { errorMessage, readAiStatus } from './status';

const responseSchema = z.object({
  items: z
    .array(
      z.object({
        type: z.enum(AI_ENTITY_TYPES),
        text: z.string().max(300),
        reason: z.string().max(300).optional(),
      }),
    )
    .max(50),
});

/** Parses and validates model output. Invalid output yields no candidates. */
export function parseDetectionResponse(raw: string): AiCandidate[] {
  try {
    const parsed = responseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.items : [];
  } catch {
    return [];
  }
}

const MAX_CHUNKS = 8;
const CHUNK_TIMEOUT_MS = 30_000;
const CACHE_LIMIT = 200;

/** chunk text → candidates. In memory only; cleared when the offscreen document closes. */
const chunkCache = new Map<string, AiCandidate[]>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs on-device context detection. Never touches the cloud: the model is
 * ONLY_ON_DEVICE and we also refuse to run unless Nano is already downloaded.
 */
export async function detectContext(text: string): Promise<AiDetectResult> {
  const status = await readAiStatus();
  if (status.state !== 'ready') {
    return { ok: false, reason: `on-device AI ${status.state}`, notSetUp: true };
  }

  const chunks = chunkText(text).slice(0, MAX_CHUNKS);
  const candidates: AiCandidate[] = [];
  try {
    for (const chunk of chunks) {
      candidates.push(...(await detectChunk(chunk)));
    }
    return { ok: true, candidates };
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }
}

function detectChunk(chunk: string): Promise<AiCandidate[]> {
  const cached = chunkCache.get(chunk);
  if (cached) return Promise.resolve(cached);

  // Nano runs one prompt at a time; serialise to avoid piling up sessions.
  const run = queue.then(async () => {
    const result = await withTimeout(
      getDetectionModel().generateContent(`Text:\n"""\n${chunk}\n"""`),
      CHUNK_TIMEOUT_MS,
    );
    if (result.response.inferenceSource !== InferenceSource.ON_DEVICE) {
      // Defence in depth: ONLY_ON_DEVICE should make this impossible.
      throw new Error('Refusing non-on-device detection result.');
    }
    const items = parseDetectionResponse(result.response.text());
    if (chunkCache.size >= CACHE_LIMIT) {
      const oldest = chunkCache.keys().next().value;
      if (oldest !== undefined) chunkCache.delete(oldest);
    }
    chunkCache.set(chunk, items);
    return items;
  });
  queue = run.catch(() => undefined);
  return run;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('On-device model timed out.')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
