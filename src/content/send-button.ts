/**
 * Generic "send" button detection, so the guard can hold a send while the
 * on-device check finishes and then replay it. Works across chat sites without
 * per-site selectors: ChatGPT ("send-button"), Gemini/Claude ("Send message"),
 * Perplexity/Copilot ("Submit").
 */

const SEND_LABEL = /\b(send|submit)\b/i;
/** How far up from the editor to look for its send button. */
const MAX_DEPTH = 8;

export function isSendButton(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLButtonElement && el.type === 'submit') return true;
  const text = (el.textContent ?? '').trim();
  const label = [
    el.getAttribute('aria-label'),
    el.getAttribute('title'),
    el.getAttribute('data-testid'),
    text.length <= 20 ? text : '',
  ].join(' ');
  return SEND_LABEL.test(label);
}

/** The clicked button, if the click was on a send button near `editor`. */
export function sendButtonFromEvent(event: Event, editor: HTMLElement): HTMLElement | null {
  for (const node of event.composedPath()) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.matches('button, [role="button"]')) {
      return isSendButton(node) && isNear(node, editor) ? node : null;
    }
  }
  return null;
}

/** Finds the send button that belongs to `editor`, searching outward. */
export function findSendButton(editor: HTMLElement): HTMLElement | null {
  let root: HTMLElement | null = editor.parentElement;
  for (let i = 0; root && i < MAX_DEPTH; i++, root = root.parentElement) {
    // ChatGPT's own id for its send button: exact, so try it first.
    const exact = root.querySelector<HTMLElement>('[data-testid="send-button"]');
    if (exact) return exact;
    for (const el of root.querySelectorAll('button, [role="button"]')) {
      if (isSendButton(el)) return el;
    }
  }
  return null;
}

function isNear(button: HTMLElement, editor: HTMLElement): boolean {
  let root: HTMLElement | null = editor.parentElement;
  for (let i = 0; root && i < MAX_DEPTH; i++, root = root.parentElement) {
    if (root.contains(button)) return true;
  }
  return false;
}
