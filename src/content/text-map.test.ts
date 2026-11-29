import { describe, expect, it } from 'vitest';
import { snapshotContentEditable } from './text-map';

function editor(html: string): HTMLElement {
  const el = document.createElement('div');
  el.contentEditable = 'true';
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

describe('snapshotContentEditable', () => {
  it('joins block elements with newlines like the user sees them', () => {
    const el = editor('<p>Hello <b>wor</b>ld</p><p>PAN ABCPE1234F</p>');
    expect(snapshotContentEditable(el).text).toBe('Hello world\nPAN ABCPE1234F\n');
  });

  it('maps offsets spanning several text nodes back to a DOM range', () => {
    const el = editor('<p>PAN ABC<b>PE12</b>34F end</p>');
    const snap = snapshotContentEditable(el);
    const start = snap.text.indexOf('ABCPE1234F');
    const range = snap.rangeFor(start, start + 10);
    expect(range?.toString()).toBe('ABCPE1234F');
  });

  it('handles <br> line breaks', () => {
    const el = editor('a<br>b');
    const snap = snapshotContentEditable(el);
    expect(snap.text).toBe('a\nb');
    expect(snap.rangeFor(2, 3)?.toString()).toBe('b');
  });

  it('skips our own UI marked data-dpg-ignore', () => {
    const el = editor('<p>hi<span data-dpg-ignore>secret ui</span></p>');
    expect(snapshotContentEditable(el).text).toBe('hi\n');
  });

  it('returns null for empty or out-of-range spans', () => {
    const snap = snapshotContentEditable(editor('<p>abc</p>'));
    expect(snap.rangeFor(1, 1)).toBeNull();
    expect(snap.rangeFor(10, 20)).toBeNull();
  });
});
