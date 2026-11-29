import type { Finding } from '@/core/types';
import type { TextSnapshot } from './text-map';

/**
 * Underlines findings with the CSS Custom Highlight API. Unlike wrapping text
 * in <span>s, this never touches the editor's DOM, so it can't fight React or
 * ProseMirror. Not possible inside <textarea>; there we rely on the badge.
 */
const RULE = 'dpg-rule';
const AI = 'dpg-ai';

const STYLE = `
::highlight(${RULE}) { background-color: rgb(225 29 72 / 0.14); text-decoration: underline wavy rgb(225 29 72); text-decoration-thickness: 1.5px; }
::highlight(${AI}) { background-color: rgb(217 119 6 / 0.14); text-decoration: underline wavy rgb(217 119 6); text-decoration-thickness: 1.5px; }
`;

const supported = () => typeof CSS !== 'undefined' && 'highlights' in CSS;

let styleInjected = false;
function ensureStyle() {
  if (styleInjected) return;
  const style = document.createElement('style');
  style.dataset.dpg = 'highlights';
  style.textContent = STYLE;
  (document.head ?? document.documentElement).append(style);
  styleInjected = true;
}

export function highlightFindings(snapshot: TextSnapshot, findings: readonly Finding[]): void {
  if (!supported()) return;
  ensureStyle();
  const rule = new Highlight();
  const ai = new Highlight();
  for (const f of findings) {
    const range = snapshot.rangeFor(f.start, f.end);
    if (range) (f.source === 'rule' ? rule : ai).add(range);
  }
  CSS.highlights.set(RULE, rule);
  CSS.highlights.set(AI, ai);
}

export function clearHighlights(): void {
  if (!supported()) return;
  CSS.highlights.delete(RULE);
  CSS.highlights.delete(AI);
}
