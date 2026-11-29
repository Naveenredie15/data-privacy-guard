import { InferenceSource } from 'firebase/ai';
import { scanWithRules } from '@/core/engine';
import type { EntityType } from '@/core/types';
import { ENTITY_INFO } from '@/core/types';
import { type InferenceOrigin, sendMessage } from '@/lib/messaging';
import { getExplainModel, getRewriteModel } from './models';

export interface AssistResult {
  text: string;
  source: InferenceOrigin;
}

export class RawValueError extends Error {
  constructor(readonly types: EntityType[]) {
    super('Text still contains sensitive values. Mask it before using AI assist.');
    this.name = 'RawValueError';
  }
}

/**
 * Guard for every request that may reach the cloud: rules must find nothing.
 * This is what makes "0 raw values sent to cloud" a property of the code.
 */
function assertMasked(text: string): void {
  const raw = scanWithRules(text);
  if (raw.length > 0) {
    void sendMessage('bumpLedger', { cloudCallsBlocked: 1 }).catch(() => undefined);
    throw new RawValueError([...new Set(raw.map((f) => f.type))]);
  }
}

async function recordSource(source: AssistResult['source']) {
  await sendMessage(
    'bumpLedger',
    source === InferenceSource.IN_CLOUD ? { cloudCalls: 1 } : { onDeviceScans: 1 },
  ).catch(() => undefined);
}

/**
 * Rewrites an already-masked prompt. Default: on-device first, cloud fallback.
 * `preferCloud` flips the order (bigger model; still masked text only).
 */
export async function safeRewrite(maskedText: string, preferCloud = false): Promise<AssistResult> {
  assertMasked(maskedText);
  const result = await getRewriteModel(preferCloud).generateContent(maskedText);
  const source = result.response.inferenceSource ?? InferenceSource.IN_CLOUD;
  await recordSource(source);
  return { text: result.response.text().trim(), source };
}

/** Explains why a data type is sensitive. Only the type label is sent. */
export async function explainRisk(type: EntityType, preferCloud = false): Promise<AssistResult> {
  const prompt = `Kind of data: ${ENTITY_INFO[type].label}`;
  assertMasked(prompt);
  const result = await getExplainModel(preferCloud).generateContent(prompt);
  const source = result.response.inferenceSource ?? InferenceSource.IN_CLOUD;
  await recordSource(source);
  return { text: result.response.text().trim(), source };
}
