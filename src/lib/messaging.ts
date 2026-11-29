import { defineExtensionMessaging } from '@webext-core/messaging';
import type { AiCandidate } from '@/core/engine';
import type { EntityType } from '@/core/types';
import type { AiMode, PrivacyEventAction } from './storage';

/** Where a model call ran. Mirrors Firebase's `InferenceSource` values. */
export type InferenceOrigin = 'on_device' | 'in_cloud';

/**
 * Where rewrite/explain may run. `cloud_only` never touches Nano (cloud mode);
 * if the cloud fails, the call fails instead of falling back.
 */
export type AssistRoute = 'device_first' | 'cloud_first' | 'cloud_only';

export type AiAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export type AiStatus =
  | { state: 'ready' }
  | { state: 'needs-download' }
  | { state: 'downloading' }
  | { state: 'unavailable'; reason: string }
  | { state: 'not-configured' };

/** Whether Gemini Nano has been used in the open offscreen document (so it may hold memory). */
export interface ModelMemory {
  loaded: boolean;
  /** Epoch ms of the last AI check, if loaded. */
  lastUse?: number;
}

export type AiDetectResult =
  | { ok: true; candidates: AiCandidate[]; source: InferenceOrigin }
  /** `notSetUp`: Nano isn't installed/configured at all (vs. a failed run). */
  | { ok: false; reason: string; notSetUp?: boolean };

export interface LedgerUpdate {
  site: string;
  action: PrivacyEventAction;
  /** Count per entity type. */
  types: Partial<Record<EntityType, number>>;
}

/**
 * Message protocol. Raw text only travels between extension contexts on this
 * device (content script → background → offscreen). It is never persisted.
 */
interface ProtocolMap {
  /** Content script → background: run context detection (where depends on settings.aiMode). */
  detectContext(data: { text: string }): AiDetectResult;
  /** Background → offscreen document: actually call the on-device model. */
  offscreenDetect(data: { text: string; mode: AiMode }): AiDetectResult;
  /** Any → background: on-device AI status. */
  getAiStatus(): AiStatus;
  offscreenStatus(): AiStatus;
  /** Side panel → background: is the model loaded in memory right now? */
  getModelMemory(): ModelMemory;
  /** Side panel → background: free the model's memory now. It reloads on the next check. */
  unloadModel(): void;
  /** Content script → background: record counts (no values). */
  recordLedger(data: LedgerUpdate): void;
  /** Any → background: add to ledger counters. Background is the only ledger writer. */
  bumpLedger(data: Partial<Record<LedgerCounter, number>>): void;
  /** Content script → background: number of open findings, for the toolbar badge. */
  setFindingCount(data: { count: number }): void;
  /** Content script → background → offscreen: explain why a type is sensitive (type only). */
  explainRisk(data: { type: EntityType }): ExplainResult;
  offscreenExplain(data: { type: EntityType; route: AssistRoute }): ExplainResult;
  /** Background → offscreen: has this document used Gemini Nano yet? */
  offscreenNanoUsed(): boolean;
}

export type LedgerCounter = 'onDeviceScans' | 'cloudScans' | 'cloudCalls' | 'cloudCallsBlocked';

export type ExplainResult =
  | { ok: true; text: string; source: InferenceOrigin }
  | { ok: false; reason: string };

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
