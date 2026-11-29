import { type AiCandidate, scanWithRules, verifyAiCandidates } from '@/core/engine';
import { applyReplacements, PlaceholderVault, planReplacements } from '@/core/masking';
import type { DetectorGroup, EntityType, Finding } from '@/core/types';
import { ENTITY_INFO } from '@/core/types';
import { type LedgerUpdate, sendMessage } from '@/lib/messaging';
import type { SiteAdapter } from '@/lib/sites';
import { isSafeDeletion, type Span } from './edit-reuse';
import { type EditorHandle, resolveEditor } from './editor';
import { clearHighlights, highlightFindings } from './highlighter';
import { ReplyRestorer } from './restorer';
import { findSendButton, sendButtonFromEvent } from './send-button';
import { type AiCheckState, Badge, type BadgeState } from './ui/badge';

const RULE_DEBOUNCE_MS = 60;
const AI_DEBOUNCE_MS = 700;
/** Longer pause when the last check ran in the cloud: fewer calls while typing a lot. */
const CLOUD_DEBOUNCE_MS = 1500;
const MIN_AI_WORDS = 3;
const POLL_MS = 1000;
/** Safety cap on a held send; the model itself times out sooner per chunk. */
const SEND_HOLD_MAX_MS = 60_000;

/**
 * False once the extension was reloaded or updated while this tab stayed open:
 * this script is orphaned and can't reach the extension any more. Rules,
 * underlines and masking still work here; the AI check doesn't.
 */
const extensionAlive = () => typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);

export interface GuardOptions {
  site: string;
  /** Present on Tier 1 sites: enables reply restore. */
  adapter?: SiteAdapter;
  groups: ReadonlySet<DetectorGroup>;
}

/**
 * Watches whichever editable element the user is typing in, runs detection,
 * and drives the highlight + badge UI. One instance per page.
 *
 * Privacy: values live only in this object's memory (and the vault). Nothing
 * here writes values to storage or logs.
 */
export class ComposerGuard {
  readonly #opts: GuardOptions;
  readonly #vault = new PlaceholderVault();
  readonly #badge: Badge;
  readonly #restorer: ReplyRestorer | null;
  #groups: ReadonlySet<DetectorGroup>;
  #editor: EditorHandle | null = null;
  #editorObserver: MutationObserver | null = null;
  #text = '';
  #rules: Finding[] = [];
  #ai: Finding[] = [];
  #aiCandidates: AiCandidate[] = [];
  #aiCheck: AiCheckState = 'off';
  /** Where the last successful AI check ran. */
  #aiSource: 'on_device_ai' | 'cloud_ai' = 'on_device_ai';
  #aiReason = '';
  /** Cloud checks: the decoy the cloud received, for "What the cloud saw". */
  #aiDecoy: string | undefined;
  /** How long the last successful AI check took. */
  #aiMs: number | undefined;
  #aiSeq = 0;
  /** Text the last *successful* on-device check covered. */
  #aiCheckedText: string | null = null;
  /** Rule + AI findings (offsets) in `#aiCheckedText`, to tell whether an edit cut one. */
  #aiCheckedSpans: Span[] = [];
  /** After Mask: the text we expect next. It counts as checked (placeholders carry no info). */
  #maskExpected: { from: string; to: string } | null = null;
  /** Nano isn't installed/configured: the badge says "rules only"; don't hold sends. */
  #aiNotSetUp = false;
  /** The running on-device check, so a held send can wait for it instead of restarting. */
  #aiInflight: { text: string; done: Promise<void> } | null = null;
  /** Text the user chose to send after the on-device check failed. */
  #sendAnywayText: string | null = null;
  #holding = false;
  /** Lets our own replayed send through the interceptors. */
  #bypass = false;
  /** Values the user chose to ignore for the current message. */
  #ignored = new Set<string>();
  /** Values already counted as "detected" for the current message. */
  #counted = new Set<string>();
  #note: BadgeState['note'];
  #ruleTimer = 0;
  #aiTimer = 0;
  #countTimer = 0;
  #pollTimer = 0;
  #lastBadgeCount = -1;

  constructor(opts: GuardOptions) {
    this.#opts = opts;
    this.#groups = opts.groups;
    this.#badge = new Badge({
      maskAll: () => this.#mask(this.#visible()),
      maskOne: (fs) => this.#mask(fs),
      ignoreOne: (f) => {
        this.#ignored.add(f.value);
        this.#render();
      },
      ignoreAll: () => {
        for (const f of this.#visible()) this.#ignored.add(f.value);
        this.#render();
      },
      explain: (type, label) => void this.#explain(type, label),
    });
    this.#restorer = opts.adapter
      ? new ReplyRestorer(this.#vault, opts.adapter.replySelectors, (counts) =>
          this.#record('restored', counts),
        )
      : null;
  }

  start(): void {
    document.addEventListener('focusin', this.#onFocus, true);
    document.addEventListener('input', this.#onInput, true);
    window.addEventListener('keydown', this.#onKeyDown, true);
    window.addEventListener('click', this.#onClick, true);
    this.#restorer?.start();
    this.#pollTimer = window.setInterval(this.#poll, POLL_MS);
    const active = document.activeElement;
    if (active instanceof HTMLElement)
      this.#onFocus({ composedPath: () => [active] } as unknown as Event);
  }

  stop(): void {
    document.removeEventListener('focusin', this.#onFocus, true);
    document.removeEventListener('input', this.#onInput, true);
    window.removeEventListener('keydown', this.#onKeyDown, true);
    window.removeEventListener('click', this.#onClick, true);
    this.#editorObserver?.disconnect();
    this.#restorer?.stop();
    for (const t of [this.#ruleTimer, this.#aiTimer, this.#countTimer]) clearTimeout(t);
    clearInterval(this.#pollTimer);
    clearHighlights();
    this.#badge.destroy();
    this.#vault.clear();
    void sendMessage('setFindingCount', { count: 0 }).catch(() => undefined);
  }

  setGroups(groups: ReadonlySet<DetectorGroup>): void {
    this.#groups = groups;
    this.#aiCandidates = [];
    this.#forgetCheck();
    this.#scanRules();
    this.#scheduleAi();
  }

  // --- input tracking -------------------------------------------------------

  #onFocus = (event: Event) => {
    const editor = resolveEditor(event);
    if (!editor || editor.el === this.#editor?.el) return;
    this.#setEditor(editor);
  };

  #onInput = (event: Event) => {
    const editor = resolveEditor(event);
    if (!editor) return;
    if (editor.el !== this.#editor?.el) this.#setEditor(editor);
    else this.#onChange();
  };

  /** Catches programmatic changes (e.g. the site clearing the box after send). */
  #poll = () => {
    if (this.#editor && this.#editor.read().text !== this.#text) this.#onChange();
  };

  #setEditor(editor: EditorHandle) {
    this.#editorObserver?.disconnect();
    this.#editor = editor;
    this.#text = '';
    this.#rules = [];
    this.#ai = [];
    this.#aiCandidates = [];
    this.#forgetCheck();
    this.#ignored.clear();
    this.#note = undefined;
    this.#badge.attach(editor.el);
    this.#prewarm();
    if (editor.kind === 'content-editable') {
      this.#editorObserver = new MutationObserver(() => this.#onChange());
      this.#editorObserver.observe(editor.el, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    this.#onChange();
  }

  #lastPrewarm = 0;

  /** Ask the background to load Nano now, so the first check doesn't wait for it. */
  #prewarm() {
    if (!extensionAlive() || Date.now() - this.#lastPrewarm < 60_000) return;
    this.#lastPrewarm = Date.now();
    void sendMessage('prewarm').catch(() => undefined);
  }

  #onChange() {
    clearTimeout(this.#ruleTimer);
    this.#ruleTimer = window.setTimeout(() => this.#scanRules(), RULE_DEBOUNCE_MS);
    this.#scheduleAi();
  }

  // --- detection ------------------------------------------------------------

  #scanRules() {
    const editor = this.#editor;
    if (!editor?.el.isConnected) {
      this.#editor = null;
      this.#render();
      return;
    }
    const text = editor.read().text;
    if (text.trim() === '' && this.#text.trim() !== '') this.#onMessageCleared();
    this.#text = text;
    this.#rules = scanWithRules(text, { groups: this.#groups });
    // Re-anchor previous AI results against the new text so underlines persist while typing.
    this.#ai = verifyAiCandidates(
      text,
      this.#aiCandidates,
      this.#rules,
      this.#groups,
      this.#aiSource,
    );
    this.#render();
    this.#scheduleCount();
  }

  #scheduleAi() {
    clearTimeout(this.#aiTimer);
    if (!this.#groups.has('context')) {
      this.#aiCheck = 'off';
      this.#aiReason = 'Personal context detection is turned off';
      return;
    }
    const wait =
      this.#aiCheck === 'on' && this.#aiSource === 'cloud_ai' ? CLOUD_DEBOUNCE_MS : AI_DEBOUNCE_MS;
    this.#aiTimer = window.setTimeout(() => void this.#scanAi(), wait);
  }

  #scanAi(): Promise<void> {
    const text = this.#text;
    const done = this.#runAi(text).finally(() => {
      if (this.#aiInflight?.done === done) this.#aiInflight = null;
    });
    this.#aiInflight = { text, done };
    return done;
  }

  async #runAi(text: string) {
    if (text.trim().split(/\s+/).length < MIN_AI_WORDS) return;
    if (!extensionAlive()) {
      this.#orphaned();
      return;
    }
    if (this.#canReuseCheck(text)) {
      // Only deleted whole words, or masked: nothing new to find. No model call.
      ++this.#aiSeq; // and ignore any older check still running
      this.#markChecked(text);
      this.#aiCheck = 'on';
      this.#aiMs = undefined;
      this.#render();
      return;
    }
    const seq = ++this.#aiSeq;
    // Send the model text with rule findings already replaced: less noise, and
    // the model never needs to see IDs or secrets at all.
    const scrubbed = applyReplacements(
      text,
      this.#rules.map((f) => ({ start: f.start, end: f.end, placeholder: `[${f.type}]` })),
    );
    this.#aiCheck = 'scanning';
    this.#render();
    let result: Awaited<ReturnType<typeof sendMessage<'detectContext'>>>;
    try {
      result = await sendMessage('detectContext', { text: scrubbed });
    } catch (error) {
      if (!extensionAlive()) {
        this.#orphaned();
        return;
      }
      result = { ok: false, reason: error instanceof Error ? error.message : 'extension error' };
    }
    if (seq !== this.#aiSeq) return; // a newer scan superseded this one
    this.#aiNotSetUp = !result.ok && result.notSetUp === true;
    if (result.ok) {
      this.#aiCheck = 'on';
      this.#aiSource = result.source === 'in_cloud' ? 'cloud_ai' : 'on_device_ai';
      // Hybrid: why the smart switch picked this side (e.g. "CPU busy (92%)").
      this.#aiReason = result.route ?? '';
      this.#aiMs = result.ms;
      this.#aiDecoy = result.source === 'in_cloud' ? result.decoy : undefined;
      this.#aiCandidates = result.candidates;
      this.#markChecked(text);
    } else {
      this.#forgetCheck();
      // Fail closed: no cloud fallback, rules keep running.
      this.#aiCheck = 'off';
      this.#aiReason = result.reason;
      this.#aiDecoy = undefined;
      this.#aiCandidates = [];
    }
    this.#ai = verifyAiCandidates(
      this.#text,
      this.#aiCandidates,
      this.#rules,
      this.#groups,
      this.#aiSource,
    );
    this.#render();
    this.#scheduleCount();
  }

  /**
   * The last successful check still covers `text` when the user only deleted
   * whole words (no word cut or joined, no flagged value cut in part), or only
   * masked. See `isSafeDeletion` for the edge cases.
   */
  #canReuseCheck(text: string): boolean {
    const prev = this.#aiCheckedText;
    if (prev === null || prev === text) return prev === text;
    const mask = this.#maskExpected;
    if (mask && mask.from === prev && mask.to === text) return true;
    return isSafeDeletion(prev, text, this.#aiCheckedSpans);
  }

  /** Records `text` as checked, with where its findings sit (for the next edit). */
  #markChecked(text: string) {
    const rules = scanWithRules(text, { groups: this.#groups });
    const ai = verifyAiCandidates(text, this.#aiCandidates, rules, this.#groups, this.#aiSource);
    this.#aiCheckedText = text;
    this.#aiCheckedSpans = [...rules, ...ai].map(({ start, end }) => ({ start, end }));
    this.#maskExpected = null;
  }

  #forgetCheck() {
    this.#aiCheckedText = null;
    this.#aiCheckedSpans = [];
    this.#maskExpected = null;
  }

  /** Extension updated under this tab: rules only, never hold a send, ask for a refresh. */
  #orphaned() {
    this.#aiNotSetUp = true;
    this.#aiCheck = 'off';
    this.#aiReason = 'extension was updated';
    this.#aiCandidates = [];
    this.#note = {
      kind: 'info',
      text: 'Data Privacy Guard was updated. Refresh this page to turn the AI check back on.',
    };
    this.#render();
  }

  #onMessageCleared() {
    this.#ignored.clear();
    this.#counted.clear();
    this.#aiCandidates = [];
    this.#sendAnywayText = null;
    this.#note = undefined;
  }

  // --- send hold ----------------------------------------------------------
  //
  // Rules run in ~1 ms, but Nano takes 1-3 s. If the user sends before Nano
  // has checked the current text, hold the send, finish the check, then either
  // replay the send (nothing new found) or stop and show what was found. The
  // user can always send again: this warns, it never blocks.

  #onKeyDown = (e: KeyboardEvent) => {
    // Only Tier 1 chat sites, where Enter means send. On other sites (Gmail,
    // GitHub) Enter is a newline and must never be swallowed.
    if (this.#bypass || !this.#opts.adapter) return;
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing) return;
    const editor = this.#editor;
    if (!editor || !e.composedPath().includes(editor.el)) return;
    this.#maybeHold(e, () => {
      const button = findSendButton(editor.el);
      if (button) button.click();
      else
        editor.el.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            bubbles: true,
            cancelable: true,
            composed: true,
          }),
        );
    });
  };

  #onClick = (e: MouseEvent) => {
    if (this.#bypass) return;
    const editor = this.#editor;
    if (!editor?.el.isConnected) return;
    const button = sendButtonFromEvent(e, editor.el);
    if (button) this.#maybeHold(e, () => button.click());
  };

  #maybeHold(e: Event, replay: () => void) {
    if (this.#holding) {
      // Second press while we wait: swallow it so the message isn't sent twice.
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const text = this.#editor?.read().text ?? '';
    if (!this.#aiPendingFor(text)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void this.#holdThenSend(replay);
  }

  /** True until the on-device model has finished checking exactly this text. */
  #aiPendingFor(text: string): boolean {
    if (!this.#groups.has('context') || this.#aiNotSetUp || !extensionAlive()) return false;
    if (text.trim().split(/\s+/).length < MIN_AI_WORDS) return false;
    return this.#aiCheckedText !== text && this.#sendAnywayText !== text;
  }

  async #holdThenSend(replay: () => void) {
    this.#holding = true;
    try {
      this.#scanRules(); // sync #text with the editor
      const before = new Set(this.#visible().map((f) => f.value));
      const text = this.#text;
      this.#note = { kind: 'info', text: 'Running the AI check before sending…' };
      this.#badge.open();
      this.#render();

      // Wait for the check of exactly this text: reuse a running one, else start one.
      clearTimeout(this.#aiTimer);
      const running = this.#aiInflight?.text === text ? this.#aiInflight.done : this.#scanAi();
      await Promise.race([running, sleep(SEND_HOLD_MAX_MS)]);
      if (this.#text !== text) return; // user edited while we waited; they'll send again

      const fresh = new Set(
        this.#visible()
          .filter((f) => !before.has(f.value))
          .map((f) => f.value),
      );
      if (fresh.size > 0) {
        this.#note = {
          kind: 'error',
          text: `Not sent: found ${fresh.size} more sensitive item${fresh.size === 1 ? '' : 's'}. Mask or ignore, then send again.`,
        };
        this.#render();
        return;
      }
      if (this.#aiCheckedText !== text && !this.#aiNotSetUp) {
        // The check failed or never finished: don't send silently. A second
        // press sends with rules only (warn, never block).
        this.#sendAnywayText = text;
        this.#note = {
          kind: 'error',
          text: `Not sent: the AI check didn't finish${this.#aiReason ? ` (${this.#aiReason})` : ''}. Press send again to send with rules only.`,
        };
        this.#render();
        return;
      }
      this.#note = undefined;
      this.#render();
      this.#bypass = true;
      try {
        replay();
      } finally {
        this.#bypass = false;
      }
    } finally {
      this.#holding = false;
    }
  }

  // --- actions --------------------------------------------------------------

  #visible(): Finding[] {
    return [...this.#rules, ...this.#ai]
      .filter((f) => !this.#ignored.has(f.value))
      .sort((a, b) => a.start - b.start);
  }

  #mask(findings: Finding[]) {
    const editor = this.#editor;
    if (!editor || findings.length === 0) return;
    const replacements = planReplacements(findings, this.#vault);
    const ok = editor.replace(
      replacements,
      findings.map((f) => f.value),
    );
    if (ok) {
      this.#note = undefined;
      this.#record('masked', countTypes(findings));
      // If the text was checked, its masked version is checked too: Enter sends right away.
      if (this.#aiCheckedText === this.#text) {
        this.#maskExpected = {
          from: this.#text,
          to: applyReplacements(this.#text, replacements),
        };
      }
    } else {
      const masked = applyReplacements(this.#text, replacements);
      this.#note = {
        kind: 'error',
        text: "This site's editor blocked automatic masking.",
        action: {
          label: 'Copy masked text',
          run: () => {
            void navigator.clipboard.writeText(masked).then(() => {
              this.#note = {
                kind: 'info',
                text: 'Masked text copied. Paste it to replace your message.',
              };
              this.#render();
            });
          },
        },
      };
    }
    this.#scanRules();
  }

  async #explain(type: EntityType, label?: string) {
    this.#note = {
      kind: 'info',
      text: `Why is a ${(label ?? ENTITY_INFO[type].label).toLowerCase()} risky? Thinking…`,
    };
    this.#render();
    try {
      const res = await sendMessage('explainRisk', { type, label });
      this.#note = res.ok
        ? {
            kind: 'info',
            text: `${res.text} (${res.source === 'on_device' ? 'on-device' : 'cloud, type only'})`,
          }
        : { kind: 'error', text: `Couldn't explain: ${res.reason}` };
    } catch {
      this.#note = { kind: 'error', text: "Couldn't reach the extension. Reload the page." };
    }
    this.#render();
  }

  // --- output ---------------------------------------------------------------

  #render() {
    const editor = this.#editor;
    const visible = editor ? this.#visible() : [];
    if (editor) highlightFindings(editor.read(), visible);
    else clearHighlights();
    this.#badge.update({
      findings: visible,
      aiCheck: this.#aiCheck,
      aiSource: this.#aiSource,
      aiReason: this.#aiReason,
      cloudSaw: this.#aiDecoy,
      aiMs: this.#aiMs,
      note: this.#note,
    });
    if (visible.length !== this.#lastBadgeCount) {
      this.#lastBadgeCount = visible.length;
      void sendMessage('setFindingCount', { count: visible.length }).catch(() => undefined);
    }
  }

  /** Counts each value once per message, after typing settles. */
  #scheduleCount() {
    clearTimeout(this.#countTimer);
    this.#countTimer = window.setTimeout(() => {
      const fresh = this.#visible().filter((f) => !this.#counted.has(f.value));
      if (fresh.length === 0) return;
      for (const f of fresh) this.#counted.add(f.value);
      this.#record('detected', countTypes(fresh));
    }, 1500);
  }

  #record(action: LedgerUpdate['action'], types: LedgerUpdate['types']) {
    void sendMessage('recordLedger', { site: this.#opts.site, action, types }).catch(
      () => undefined,
    );
  }
}

function countTypes(findings: readonly Finding[]): Partial<Record<EntityType, number>> {
  const out: Partial<Record<EntityType, number>> = {};
  for (const f of findings) out[f.type] = (out[f.type] ?? 0) + 1;
  return out;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
