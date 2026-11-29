export const BADGE_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.root {
  position: fixed; z-index: 2147483646; font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #0f172a;
}
.pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 8px; border-radius: 999px;
  border: 1px solid #fecdd3; background: #fff1f2; color: #9f1239; cursor: pointer; font: inherit; font-weight: 600;
  box-shadow: 0 1px 3px rgb(15 23 42 / 0.12);
}
.pill.ai { border-color: #fde68a; background: #fffbeb; color: #92400e; }
.pill.scanning { border-color: #bfdbfe; background: #eff6ff; color: #1e40af; cursor: default; }
.pill.safe { border-color: #a7f3d0; background: #ecfdf5; color: #047857; cursor: default; }
.spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: dpg-spin 0.8s linear infinite; flex-shrink: 0; }
.checking { font-weight: 500; opacity: 0.8; }
@keyframes dpg-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; border-right-color: currentColor; opacity: 0.6; } }
.pill:focus-visible, button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.pill svg { width: 14px; height: 14px; }
.panel {
  position: absolute; right: 0; width: 340px; max-height: 420px; display: flex; flex-direction: column;
  background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 12px 32px rgb(15 23 42 / 0.18);
  overflow: hidden;
}
.panel.up { bottom: calc(100% + 8px); }
.panel.down { top: calc(100% + 8px); }
.head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid #f1f5f9; }
.head h2 { margin: 0; font-size: 13px; font-weight: 700; }
.status { font-size: 11px; color: #64748b; }
.status.on { color: #047857; }
.list { list-style: none; margin: 0; padding: 4px 0; overflow-y: auto; }
.item { padding: 8px 12px; display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; }
.item + .item { border-top: 1px solid #f8fafc; }
.label { font-weight: 600; }
.chip { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 999px; font-size: 10px; font-weight: 600; vertical-align: 1px; }
.chip.rule { background: #ffe4e6; color: #9f1239; }
.chip.on_device_ai { background: #fef3c7; color: #92400e; }
.chip.cloud_ai { background: #e0f2fe; color: #075985; }
.meta { grid-column: 1; color: #64748b; font-size: 12px; }
.preview { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.5px; }
.actions { grid-row: 1 / span 2; grid-column: 2; display: flex; gap: 4px; align-items: center; }
button.link { all: unset; cursor: pointer; color: #2563eb; font-size: 12px; }
button.btn { font: inherit; font-size: 12px; padding: 4px 8px; border-radius: 6px; border: 1px solid #e2e8f0; background: #fff; cursor: pointer; color: #0f172a; }
button.btn:hover { background: #f8fafc; }
button.primary { background: #0f172a; color: #fff; border-color: #0f172a; }
button.primary:hover { background: #1e293b; }
.foot { display: flex; gap: 6px; justify-content: flex-end; padding: 10px 12px; border-top: 1px solid #f1f5f9; background: #f8fafc; }
.note { padding: 8px 12px; font-size: 12px; color: #334155; background: #f1f5f9; border-top: 1px solid #e2e8f0; }
.note.error { background: #fff1f2; color: #9f1239; }
.decoy { flex-shrink: 0; border-top: 1px solid #e2e8f0; background: #f0f9ff; padding: 6px 12px 8px; }
.decoy summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #075985; }
.decoy-text { margin: 6px 0 4px; max-height: 96px; overflow-y: auto; padding: 6px 8px; border-radius: 6px; background: #fff; border: 1px solid #bae6fd; font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
.decoy-help { margin: 0; font-size: 11px; color: #0c4a6e; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`;

export const SHIELD_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
