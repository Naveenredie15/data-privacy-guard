/**
 * Maps between the plain text of an editable element and DOM positions.
 *
 * Rich editors (ProseMirror, Quill, Lexical) split text across many nodes and
 * use block elements for lines. We build the plain text the user sees, and keep
 * enough bookkeeping to turn text offsets back into DOM Ranges for underlining
 * and masking — without ever modifying the editor's DOM.
 */

interface Segment {
  node: Text;
  start: number;
}

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TR',
  'UL',
]);

export interface TextSnapshot {
  readonly text: string;
  /** DOM Range covering [start, end), or null if the offsets fall outside text nodes. */
  rangeFor(start: number, end: number): Range | null;
}

export function snapshotContentEditable(root: HTMLElement): TextSnapshot {
  const segments: Segment[] = [];
  let text = '';

  const newline = () => {
    if (text.length > 0 && !text.endsWith('\n')) text += '\n';
  };

  const walk = (node: Node) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = child as Text;
        if (t.data.length === 0) continue;
        segments.push({ node: t, start: text.length });
        text += t.data;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (el.tagName === 'BR') {
          text += '\n';
          continue;
        }
        if (
          el.tagName === 'STYLE' ||
          el.tagName === 'SCRIPT' ||
          el.hasAttribute('data-dpg-ignore')
        ) {
          continue;
        }
        const block = BLOCK_TAGS.has(el.tagName);
        if (block) newline();
        walk(el);
        if (block) newline();
      }
    }
  };
  walk(root);

  const locate = (offset: number, preferEnd: boolean): { node: Text; offset: number } | null => {
    // Binary search for the last segment starting at or before `offset`.
    let lo = 0;
    let hi = segments.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      // biome-ignore lint/style/noNonNullAssertion: mid is within bounds
      if (segments[mid]!.start <= offset) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    for (let i = Math.max(idx, 0); i < segments.length; i++) {
      // biome-ignore lint/style/noNonNullAssertion: i is within bounds
      const seg = segments[i]!;
      const len = seg.node.data.length;
      if (offset < seg.start) return preferEnd ? null : { node: seg.node, offset: 0 };
      if (offset < seg.start + len || (preferEnd && offset === seg.start + len)) {
        // Prefer the end of the previous segment for end positions on a boundary.
        if (preferEnd && offset === seg.start && i > 0) {
          // biome-ignore lint/style/noNonNullAssertion: i > 0
          const prev = segments[i - 1]!;
          if (prev.start + prev.node.data.length === offset) {
            return { node: prev.node, offset: prev.node.data.length };
          }
        }
        return { node: seg.node, offset: offset - seg.start };
      }
    }
    return null;
  };

  return {
    text,
    rangeFor(start, end) {
      if (end <= start) return null;
      const a = locate(start, false);
      const b = locate(end, true);
      if (!a || !b) return null;
      const range = document.createRange();
      try {
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
      } catch {
        return null;
      }
      return range;
    },
  };
}
