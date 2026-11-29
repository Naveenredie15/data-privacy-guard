import { type AiCandidate, scanWithRules, verifyAiCandidates } from '@/core/engine';
import { applyReplacements, PlaceholderVault, planReplacements } from '@/core/masking';
import type { DetectorGroup, EntityType, Finding } from '@/core/types';
import { ENTITY_INFO } from '@/core/types';
import { type LedgerUpdate, sendMessage } from '@/lib/messaging';
import type { SiteAdapter } from '@/lib/sites';
import { type EditorHandle, resolveEditor } from './editor';
import { clearHighlights, highlightFindings } from './highlighter';
import { ReplyRestorer } from './restorer';
import { type AiCheckState, Badge, type BadgeState } from './ui/badge';

const RULE_DEBOUNCE_MS = 60;
const AI_DEBOUNCE_MS = 900;
const MIN_AI_WORDS = 3;
const POLL_MS = 1000;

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
  #aiReason = '';
  #aiSeq = 0;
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
      explain: (type) => void this.#explain(type),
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
    this.#restorer?.start();
    this.#pollTimer = window.setInterval(this.#poll, POLL_MS);
    const active = document.activeElement;
    if (active instanceof HTMLElement)
      this.#onFocus({ composedPath: () => [active] } as unknown as Event);
  }

  stop(): void {
    document.removeEventListener('focusin', this.#onFocus, true);
    document.removeEventListener('input', this.#onInput, true);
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
    this.#ignored.clear();
    this.#note = undefined;
    this.#badge.attach(editor.el);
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
    this.#ai = verifyAiCandidates(text, this.#aiCandidates, this.#rules, this.#groups);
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
    this.#aiTimer = window.setTimeout(() => void this.#scanAi(), AI_DEBOUNCE_MS);
  }

  async #scanAi() {
    const text = this.#text;
    if (text.trim().split(/\s+/).length < MIN_AI_WORDS) return;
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
      result = { ok: false, reason: error instanceof Error ? error.message : 'extension error' };
    }
    if (seq !== this.#aiSeq) return; // a newer scan superseded this one
    if (result.ok) {
      this.#aiCheck = 'on';
      this.#aiReason = '';
      this.#aiCandidates = result.candidates;
    } else {
      // Fail closed: no cloud fallback, rules keep running.
      this.#aiCheck = 'off';
      this.#aiReason = result.reason;
      this.#aiCandidates = [];
    }
    this.#ai = verifyAiCandidates(this.#text, this.#aiCandidates, this.#rules, this.#groups);
    this.#render();
    this.#scheduleCount();
  }

  #onMessageCleared() {
    this.#ignored.clear();
    this.#counted.clear();
    this.#aiCandidates = [];
    this.#note = undefined;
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

  async #explain(type: EntityType) {
    this.#note = {
      kind: 'info',
      text: `Why is a ${ENTITY_INFO[type].label.toLowerCase()} risky? Thinking…`,
    };
    this.#render();
    try {
      const res = await sendMessage('explainRisk', { type });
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
      aiReason: this.#aiReason,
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
