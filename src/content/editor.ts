import type { Replacement } from '@/core/masking';
import { snapshotContentEditable, type TextSnapshot } from './text-map';

export type EditorKind = 'text-control' | 'content-editable';

export interface EditorHandle {
  readonly el: HTMLElement;
  readonly kind: EditorKind;
  read(): TextSnapshot;
  /**
   * Replaces text ranges in place, using the editor's own input pipeline so
   * frameworks (React, ProseMirror, Quill) stay in sync. Returns true if every
   * replacement landed.
   */
  replace(replacements: readonly Replacement[], expected: readonly string[]): boolean;
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', '']);

type TextControl = HTMLTextAreaElement | HTMLInputElement;

function isTextControl(el: Element): el is TextControl {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
  }
  return false;
}

/** Finds the editable element for an event, looking through shadow roots. */
export function resolveEditor(event: Event): EditorHandle | null {
  for (const target of event.composedPath()) {
    if (!(target instanceof HTMLElement)) continue;
    if (isTextControl(target)) return textControlHandle(target);
    if (target.isContentEditable) return contentEditableHandle(outermostEditable(target));
  }
  return null;
}

function outermostEditable(el: HTMLElement): HTMLElement {
  let root = el;
  let parent = el.parentElement;
  while (parent?.isContentEditable) {
    root = parent;
    parent = parent.parentElement;
  }
  return root;
}

function textControlHandle(el: TextControl): EditorHandle {
  return {
    el,
    kind: 'text-control',
    read: () => ({ text: el.value, rangeFor: () => null }),
    replace(replacements, expected) {
      el.focus();
      const sorted = [...replacements].sort((a, b) => b.start - a.start);
      for (const r of sorted) {
        el.setSelectionRange(r.start, r.end);
        // execCommand keeps undo history and fires the events React expects.
        if (!document.execCommand('insertText', false, r.placeholder)) {
          el.setRangeText(r.placeholder, r.start, r.end, 'end');
          el.dispatchEvent(
            new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }),
          );
        }
      }
      return expected.every((v) => !el.value.includes(v));
    },
  };
}

function contentEditableHandle(el: HTMLElement): EditorHandle {
  return {
    el,
    kind: 'content-editable',
    read: () => snapshotContentEditable(el),
    replace(replacements, expected) {
      el.focus();
      const selection = window.getSelection();
      if (!selection) return false;
      // Work back to front so earlier offsets stay valid. Re-read the DOM each
      // time because the editor may re-render nodes after every edit.
      const sorted = [...replacements].sort((a, b) => b.start - a.start);
      for (const r of sorted) {
        const snap = snapshotContentEditable(el);
        const range = snap.rangeFor(r.start, r.end);
        if (!range) return false;
        selection.removeAllRanges();
        selection.addRange(range);
        if (!document.execCommand('insertText', false, r.placeholder)) return false;
      }
      const after = snapshotContentEditable(el).text;
      return expected.every((v) => !after.includes(v));
    },
  };
}
