import { previewValue } from '@/core/masking';
import { type EntityType, type Finding, findingLabel } from '@/core/types';
import { BADGE_CSS, SHIELD_ICON } from './styles';

export type AiCheckState = 'on' | 'off' | 'scanning';

export interface BadgeState {
  findings: readonly Finding[];
  aiCheck: AiCheckState;
  /** Where the last AI check ran; shown in the status line. */
  aiSource?: 'on_device_ai' | 'cloud_ai';
  aiReason?: string;
  /** Cloud checks: the decoy text the cloud model received. */
  cloudSaw?: string;
  /** Duration of the last AI check, ms. */
  aiMs?: number;
  note?: { kind: 'info' | 'error'; text: string; action?: { label: string; run: () => void } };
}

export interface BadgeActions {
  maskAll(): void;
  /** All occurrences of one value. */
  maskOne(findings: Finding[]): void;
  ignoreOne(finding: Finding): void;
  ignoreAll(): void;
  /** `label`: the AI's specific name for the item, if any. */
  explain(type: EntityType, label?: string): void;
}

const SAFE_FLASH_MS = 2000;

const SOURCE_LABEL = { rule: 'Rule', on_device_ai: 'On-device AI', cloud_ai: 'Cloud AI' } as const;

/**
 * The floating "N sensitive items" badge and its panel, isolated in a shadow
 * root so page CSS can't break it. The root is open on purpose: the badge only
 * shows partial previews of text the page already has in its own composer, so
 * closing it would add no privacy. Restored values, by contrast, use a closed
 * root (see restorer.ts).
 */
export class Badge {
  readonly #host: HTMLElement;
  readonly #root: HTMLDivElement;
  readonly #actions: BadgeActions;
  #anchor: HTMLElement | null = null;
  #open = false;
  /** Until when to show the green "Nothing sensitive" pill. */
  #safeUntil = 0;
  #safeTimer = 0;
  #decoyOpen = false;
  #state: BadgeState = { findings: [], aiCheck: 'off' };
  #raf = 0;

  constructor(actions: BadgeActions) {
    this.#actions = actions;
    this.#host = document.createElement('dpg-badge');
    this.#host.setAttribute('data-dpg-ignore', '');
    const shadow = this.#host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = BADGE_CSS;
    this.#root = document.createElement('div');
    this.#root.className = 'root';
    this.#root.hidden = true;
    shadow.append(style, this.#root);
    document.documentElement.append(this.#host);

    window.addEventListener('scroll', this.#schedulePosition, { capture: true, passive: true });
    window.addEventListener('resize', this.#schedulePosition, { passive: true });
    this.#root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.#setOpen(false);
    });
  }

  attach(anchor: HTMLElement | null): void {
    this.#anchor = anchor;
    this.#schedulePosition();
  }

  update(state: BadgeState): void {
    const finishedClean =
      this.#state.aiCheck === 'scanning' && state.aiCheck === 'on' && state.findings.length === 0;
    this.#state = state;
    if (state.aiCheck === 'scanning' || state.findings.length > 0) this.#safeUntil = 0;
    if (finishedClean) {
      // A short "all clear", so the user knows the check ran and found nothing.
      this.#safeUntil = Date.now() + SAFE_FLASH_MS;
      clearTimeout(this.#safeTimer);
      this.#safeTimer = window.setTimeout(() => this.#render(), SAFE_FLASH_MS + 50);
    }
    if (state.findings.length === 0 && !state.note) this.#open = false;
    this.#render();
  }

  /** Opens the panel (e.g. to show why a send was held). */
  open(): void {
    this.#setOpen(true);
  }

  destroy(): void {
    window.removeEventListener('scroll', this.#schedulePosition, { capture: true });
    window.removeEventListener('resize', this.#schedulePosition);
    cancelAnimationFrame(this.#raf);
    clearTimeout(this.#safeTimer);
    this.#host.remove();
  }

  #setOpen(open: boolean) {
    this.#open = open;
    this.#render();
  }

  #schedulePosition = () => {
    cancelAnimationFrame(this.#raf);
    this.#raf = requestAnimationFrame(() => this.#position());
  };

  #position() {
    const anchor = this.#anchor;
    if (!anchor?.isConnected) {
      this.#root.hidden = true;
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const top = Math.max(4, rect.top - 34);
    this.#root.style.top = `${top}px`;
    this.#root.style.right = `${Math.max(4, window.innerWidth - rect.right)}px`;
    this.#root.dataset.placement = rect.top > 460 ? 'up' : 'down';
  }

  #render() {
    const { findings, aiCheck, note } = this.#state;
    const scanning = aiCheck === 'scanning';
    const safe = !scanning && findings.length === 0 && !note && Date.now() < this.#safeUntil;
    const hasItems = findings.length > 0 || Boolean(note);
    const visible = hasItems || scanning || safe;
    this.#root.hidden = !visible || !this.#anchor?.isConnected;
    this.#root.replaceChildren();
    if (!visible) return;
    this.#position();

    // Nothing to open yet: a status pill only ("AI checking…" / "Nothing sensitive").
    if (!hasItems) {
      const status = el('div', { class: `pill ${safe ? 'safe' : 'scanning'}`, role: 'status' });
      if (safe) status.append(text('✓ Nothing sensitive'));
      else
        status.append(
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
          text('AI checking…'),
        );
      this.#root.append(status);
      return;
    }

    const onlyAi = findings.length > 0 && findings.every((f) => f.source !== 'rule');
    const pill = el('button', { class: `pill${onlyAi ? ' ai' : ''}`, type: 'button' });
    pill.setAttribute('aria-expanded', String(this.#open));
    pill.innerHTML = SHIELD_ICON;
    const groups = groupByValue(findings);
    pill.append(
      text(groups.length === 1 ? '1 sensitive item' : `${groups.length} sensitive items`),
    );
    if (scanning) {
      // Rules already found items; the AI may find more.
      pill.append(
        el('span', { class: 'spinner', 'aria-hidden': 'true' }),
        el('span', { class: 'checking' }, 'checking'),
      );
      pill.setAttribute('aria-busy', 'true');
    }
    pill.addEventListener('click', () => this.#setOpen(!this.#open));
    this.#root.append(pill);

    if (!this.#open) return;
    const panel = el('div', {
      class: `panel ${this.#root.dataset.placement ?? 'up'}`,
      role: 'dialog',
      'aria-label': 'Sensitive items',
    });

    const head = el('div', { class: 'head' });
    head.append(el('h2', {}, `Sensitive items (${groups.length})`));
    const status = el(
      'span',
      { class: `status${aiCheck === 'on' ? ' on' : ''}` },
      aiCheck === 'on'
        ? this.#state.aiSource === 'cloud_ai'
          ? 'AI check: cloud'
          : 'AI check: on-device'
        : aiCheck === 'scanning'
          ? 'AI check: scanning…'
          : 'AI check off — rules only',
    );
    if (aiCheck === 'on' && this.#state.aiMs !== undefined) {
      status.append(` · ${(this.#state.aiMs / 1000).toFixed(1)} s`);
    }
    if (this.#state.aiReason) {
      status.title = this.#state.aiReason;
      // Only explain a cloud pick ("CPU busy (92%)"); on-device needs no reason.
      if (aiCheck === 'on' && this.#state.aiSource === 'cloud_ai') {
        status.append(` · ${this.#state.aiReason}`);
      }
    }
    head.append(status);
    panel.append(head);

    const list = el('ul', { class: 'list' });
    for (const g of groups) list.append(this.#renderItem(g));
    panel.append(list);

    const { cloudSaw } = this.#state;
    if (aiCheck === 'on' && this.#state.aiSource === 'cloud_ai' && cloudSaw) {
      const box = el('details', { class: 'decoy' });
      box.open = this.#decoyOpen;
      box.addEventListener('toggle', () => {
        this.#decoyOpen = box.open;
      });
      box.append(
        el('summary', {}, 'What the cloud saw'),
        el('p', { class: 'decoy-text' }, cloudSaw),
        el(
          'p',
          { class: 'decoy-help' },
          'Digits are random, capitalised words are fake, IDs and keys are [TYPE]. Your real text stayed here.',
        ),
      );
      panel.append(box);
    }

    if (note) {
      const n = el('div', { class: `note${note.kind === 'error' ? ' error' : ''}` }, note.text);
      if (note.action) {
        const { label, run } = note.action;
        const b = el('button', { class: 'link', type: 'button' }, ` ${label}`);
        b.addEventListener('click', run);
        n.append(b);
      }
      panel.append(n);
    }

    if (findings.length > 0) {
      const foot = el('div', { class: 'foot' });
      const ignoreAll = el('button', { class: 'btn', type: 'button' }, 'Ignore all');
      ignoreAll.addEventListener('click', () => this.#actions.ignoreAll());
      const maskAll = el('button', { class: 'btn primary', type: 'button' }, 'Mask all');
      maskAll.addEventListener('click', () => this.#actions.maskAll());
      foot.append(ignoreAll, maskAll);
      panel.append(foot);
    }
    this.#root.append(panel);
  }

  #renderItem([f, ...rest]: [Finding, ...Finding[]]): HTMLLIElement {
    const all = [f, ...rest];
    const li = el('li', { class: 'item' });
    const label = el('div', { class: 'label' }, findingLabel(f));
    label.append(el('span', { class: `chip ${f.source}` }, SOURCE_LABEL[f.source]));
    const meta = el('div', { class: 'meta' });
    const count = all.length > 1 ? ` ×${all.length}` : '';
    meta.append(
      el('span', { class: 'preview' }, previewValue(f.value)),
      text(`${count}${f.reason ? ` · ${f.reason}` : ''} `),
    );
    const why = el('button', { class: 'link', type: 'button' }, 'Why risky?');
    why.addEventListener('click', () => this.#actions.explain(f.type, f.label));
    meta.append(why);

    const actions = el('div', { class: 'actions' });
    const mask = el('button', { class: 'btn', type: 'button' }, 'Mask');
    mask.addEventListener('click', () => this.#actions.maskOne(all));
    const ignore = el('button', { class: 'btn', type: 'button' }, 'Ignore');
    ignore.addEventListener('click', () => this.#actions.ignoreOne(f));
    actions.append(mask, ignore);
    li.append(label, actions, meta);
    return li;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  content?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (content !== undefined) node.textContent = content;
  return node;
}

const text = (s: string) => document.createTextNode(s);

/** One row per distinct value; the first occurrence decides type and source. */
function groupByValue(findings: readonly Finding[]): [Finding, ...Finding[]][] {
  const byValue = new Map<string, [Finding, ...Finding[]]>();
  for (const f of findings) {
    const g = byValue.get(f.value);
    if (g) g.push(f);
    else byValue.set(f.value, [f]);
  }
  return [...byValue.values()];
}
