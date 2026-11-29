import { findKnownPlaceholders, type PlaceholderVault } from '@/core/masking';
import { type EntityType, findingLabel } from '@/core/types';

export type RestoreCounts = Partial<Record<EntityType, number>>;

const REVEAL_CSS = `
:host { all: initial; display: inline; font: inherit; color: inherit; line-height: inherit; letter-spacing: inherit; }
mark { background: rgb(16 185 129 / 0.16); color: inherit; font: inherit; border-radius: 3px; padding: 0 2px;
  box-shadow: inset 0 -1.5px 0 rgb(16 185 129 / 0.7); }
`;

const QUIET_MS = 600;

/**
 * Shows real values in place of placeholders in assistant replies.
 *
 * The real value is rendered inside a *closed* shadow root, so page scripts
 * (and the chatbot's own code) can't read it back from the DOM. The chatbot
 * only ever had the placeholder.
 *
 * We wait for the reply to stop changing (streaming) before touching it, to
 * avoid fighting the site's renderer.
 */
export class ReplyRestorer {
  readonly #vault: PlaceholderVault;
  readonly #selector: string;
  readonly #onRestore: (counts: RestoreCounts) => void;
  #observer: MutationObserver | null = null;
  #timer = 0;

  constructor(
    vault: PlaceholderVault,
    replySelectors: readonly string[],
    onRestore: (counts: RestoreCounts) => void,
  ) {
    this.#vault = vault;
    this.#selector = replySelectors.join(',');
    this.#onRestore = onRestore;
  }

  start(): void {
    if (!this.#selector) return;
    this.#observer = new MutationObserver(() => this.#schedule());
    this.#observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    this.#schedule();
  }

  stop(): void {
    this.#observer?.disconnect();
    this.#observer = null;
    clearTimeout(this.#timer);
  }

  #schedule() {
    if (this.#vault.size === 0) return;
    clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => this.#restoreAll(), QUIET_MS);
  }

  #restoreAll() {
    const counts: RestoreCounts = {};
    for (const container of document.querySelectorAll<HTMLElement>(this.#selector)) {
      if (container.isContentEditable || container.closest('[contenteditable="true"]')) continue;
      this.#restoreIn(container, counts);
    }
    if (Object.keys(counts).length > 0) this.#onRestore(counts);
  }

  #restoreIn(container: HTMLElement, counts: RestoreCounts): void {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const targets: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      if (
        t.data.includes('[') &&
        !t.parentElement?.closest('[data-dpg-reveal],code,pre,textarea')
      ) {
        targets.push(t);
      }
    }
    for (const node of targets) {
      const matches = findKnownPlaceholders(node.data, this.#vault);
      // Back to front so offsets stay valid while splitting.
      for (const m of matches.reverse()) {
        const info = this.#vault.lookup(m.placeholder);
        if (!info) continue;
        const tail = node.splitText(m.start);
        tail.data = tail.data.slice(m.end - m.start);
        node.after(this.#reveal(m.placeholder, info.value, findingLabel(info)), tail);
        counts[info.type] = (counts[info.type] ?? 0) + 1;
      }
    }
  }

  #reveal(placeholder: string, value: string, label: string): HTMLElement {
    const host = document.createElement('span');
    host.setAttribute('data-dpg-reveal', '');
    host.title = `${label} restored on your device. The chatbot only saw ${placeholder}.`;
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = REVEAL_CSS;
    const mark = document.createElement('mark');
    mark.textContent = value;
    shadow.append(style, mark);
    return host;
  }
}
