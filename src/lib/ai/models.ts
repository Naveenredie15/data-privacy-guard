import {
  type GenerativeModel,
  GoogleAIBackend,
  getAI,
  getGenerativeModel,
  InferenceMode,
} from 'firebase/ai';
import { getFirebaseApp } from './firebase';
import {
  DETECTION_SYSTEM_PROMPT,
  detectionSchema,
  EXPLAIN_SYSTEM_PROMPT,
  REWRITE_SYSTEM_PROMPT,
} from './prompts';
import { LANGUAGE_OPTIONS } from './status';

/** Cloud model for hybrid calls on masked text (Firebase's hybrid default). */
export const CLOUD_MODEL = 'gemini-3.5-flash-lite';

const systemPrompt = (text: string) => [
  { role: 'system' as const, content: [{ type: 'text' as const, value: text }] },
];

const cache = new Map<string, GenerativeModel>();

function model(key: string, build: (ai: ReturnType<typeof getAI>) => GenerativeModel) {
  const hit = cache.get(key);
  if (hit) return hit;
  const app = getFirebaseApp();
  if (!app) throw new Error('Firebase is not configured for this build.');
  const created = build(getAI(app, { backend: new GoogleAIBackend() }));
  cache.set(key, created);
  return created;
}

/**
 * Detection sees RAW text, so it is ONLY_ON_DEVICE: if Nano is missing, the SDK
 * throws instead of falling back to the cloud. This is the fail-closed guarantee.
 */
export const getDetectionModel = () =>
  model('detect', (ai) =>
    getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: {
          ...LANGUAGE_OPTIONS,
          initialPrompts: systemPrompt(DETECTION_SYSTEM_PROMPT),
        },
        promptOptions: { responseConstraint: detectionSchema },
      },
    }),
  );

/**
 * Cloud context check, used only when the user picks hybrid or cloud mode.
 * Callers must pass text with rule-detected values already replaced.
 */
export const getCloudDetectionModel = () =>
  model('detect-cloud', (ai) =>
    getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: CLOUD_MODEL,
        systemInstruction: DETECTION_SYSTEM_PROMPT,
        generationConfig: { responseMimeType: 'application/json', responseSchema: detectionSchema },
      },
    }),
  );

/** Rewrite and explain only ever see masked text, so the cloud is an allowed fallback. */
export const getRewriteModel = (preferCloud = false) =>
  model(preferCloud ? 'rewrite-cloud' : 'rewrite', (ai) =>
    getGenerativeModel(ai, {
      // PREFER_IN_CLOUD still falls back to Nano when offline.
      mode: preferCloud ? InferenceMode.PREFER_IN_CLOUD : InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: { model: CLOUD_MODEL, systemInstruction: REWRITE_SYSTEM_PROMPT },
      onDeviceParams: {
        createOptions: { ...LANGUAGE_OPTIONS, initialPrompts: systemPrompt(REWRITE_SYSTEM_PROMPT) },
      },
    }),
  );

export const getExplainModel = (preferCloud = false) =>
  model(preferCloud ? 'explain-cloud' : 'explain', (ai) =>
    getGenerativeModel(ai, {
      mode: preferCloud ? InferenceMode.PREFER_IN_CLOUD : InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: { model: CLOUD_MODEL, systemInstruction: EXPLAIN_SYSTEM_PROMPT },
      onDeviceParams: {
        createOptions: { ...LANGUAGE_OPTIONS, initialPrompts: systemPrompt(EXPLAIN_SYSTEM_PROMPT) },
      },
    }),
  );
