import { InferenceSource } from 'firebase/ai';
import { z } from 'zod';
import { makeDecoy } from '@/core/decoy';
import { type AiCandidate, scanWithRules } from '@/core/engine';
import { applyReplacements } from '@/core/masking';
import type { AiDetectResult, InferenceOrigin } from '@/lib/messaging';
import type { AiMode } from '@/lib/storage';
import { chunkText } from './chunk';
import { isFirebaseConfigured } from './firebase';
import { getCloudDetectionModel, getDetectionModel } from './models';
import { AI_ENTITY_TYPES } from './prompts';
import { errorMessage, markNanoUsed, readAiStatus } from './status';

const responseSchema = z.object({
  items: z
    .array(
      z.object({
        // Optional: the model now writes only text + label; the type comes from the label.
        type: z.enum(AI_ENTITY_TYPES).optional(),
        text: z.string().max(300),
        label: z.string().max(80).optional(),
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
const MAX_DECOY_PREVIEW = 2000;

/** chunk text → candidates. In memory only; cleared when the offscreen document closes. */
const chunkCache = new Map<string, AiCandidate[]>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs the AI context check where `mode` says (see `AiMode`).
 * - on_device: ONLY_ON_DEVICE; if Nano is missing, fail closed (rules only).
 * - hybrid: Nano when ready; if Nano is missing or errors, the cloud model.
 * - cloud: the cloud model only; Nano is never loaded.
 * Before any cloud call: rule-detected values (IDs, cards, keys) become `[TYPE]`
 * placeholders (refused if any remain), then the rest becomes a same-shape
 * decoy (`makeDecoy`): random digits, made-up capitalised words. The cloud marks spans in the
 * decoy; we map them back to the real text here, on the device.
 */
export async function detectContext(
  text: string,
  mode: AiMode = 'on_device',
): Promise<AiDetectResult> {
  if (mode !== 'cloud') {
    const status = await readAiStatus();
    if (status.state === 'ready') {
      const local = await runChunks(text, 'on_device');
      if (local.ok || mode === 'on_device' || local.superseded) return local;
      // hybrid: Nano failed at runtime (e.g. out of memory) → cloud below.
    } else if (mode === 'on_device') {
      return { ok: false, reason: `on-device AI ${status.state}`, notSetUp: true };
    }
  }
  if (!isFirebaseConfigured()) {
    return { ok: false, reason: 'cloud AI not configured', notSetUp: true };
  }
  let clean: string;
  try {
    clean = scrubRuleValues(text);
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }
  const decoy = makeDecoy(clean);
  const res = await runChunks(decoy.text, 'in_cloud');
  if (!res.ok) return res;
  return {
    ...res,
    // Shown to the user as "What the cloud saw". Contains no real values.
    decoy: decoy.text.slice(0, MAX_DECOY_PREVIEW),
    candidates: res.candidates.flatMap((c) =>
      decoy.originalsOf(c.text).map((original) => ({ ...c, text: original })),
    ),
  };
}

/** Replaces every rule-detected value with `[TYPE]`, so the cloud never sees IDs or keys. */
export function scrubRuleValues(text: string): string {
  const scrubbed = applyReplacements(
    text,
    scanWithRules(text).map((f) => ({ start: f.start, end: f.end, placeholder: `[${f.type}]` })),
  );
  if (scanWithRules(scrubbed).length > 0) throw new Error('Refusing cloud check: raw values left.');
  return scrubbed;
}

/** Bumped by every on-device check; queued chunks of older checks are skipped. */
let generation = 0;

class SupersededError extends Error {}

async function runChunks(text: string, where: InferenceOrigin): Promise<AiDetectResult> {
  const chunks = chunkText(text).slice(0, MAX_CHUNKS);
  const candidates: AiCandidate[] = [];
  const gen = where === 'on_device' ? ++generation : generation;
  try {
    for (const chunk of chunks) {
      candidates.push(...(await detectChunk(chunk, where, gen)));
    }
    return { ok: true, candidates, source: where };
  } catch (error) {
    if (error instanceof SupersededError) {
      return { ok: false, reason: 'replaced by a newer check', superseded: true };
    }
    return { ok: false, reason: errorMessage(error) };
  }
}

function detectChunk(chunk: string, where: InferenceOrigin, gen: number): Promise<AiCandidate[]> {
  // Cloud chunks are random decoys, so caching them would never hit.
  const key = `${where}:${chunk}`;
  const cached = where === 'on_device' ? chunkCache.get(key) : undefined;
  if (cached) return Promise.resolve(cached);

  const call = async () => {
    // The user kept typing: don't spend Nano's time on text that is already out of date.
    if (where === 'on_device' && gen !== generation) throw new SupersededError();
    if (where === 'on_device') markNanoUsed();
    const model = where === 'on_device' ? getDetectionModel() : getCloudDetectionModel();
    const result = await withTimeout(
      model.generateContent(`Text:\n"""\n${chunk}\n"""`),
      CHUNK_TIMEOUT_MS,
    );
    if (where === 'on_device' && result.response.inferenceSource !== InferenceSource.ON_DEVICE) {
      // Defence in depth: ONLY_ON_DEVICE should make this impossible.
      throw new Error('Refusing non-on-device detection result.');
    }
    const items = parseDetectionResponse(result.response.text());
    if (chunkCache.size >= CACHE_LIMIT) {
      const oldest = chunkCache.keys().next().value;
      if (oldest !== undefined) chunkCache.delete(oldest);
    }
    if (where === 'on_device') chunkCache.set(key, items);
    return items;
  };
  // Nano runs one prompt at a time; serialise to avoid piling up sessions.
  // Cloud calls don't need the queue.
  if (where === 'in_cloud') return call();
  const run = queue.then(call);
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
