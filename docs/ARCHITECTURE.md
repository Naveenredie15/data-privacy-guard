# Architecture

## Contexts

```
 page (chatgpt.com, …)                       extension
┌──────────────────────────┐   runtime msg   ┌──────────────────────┐   runtime msg   ┌────────────────────────┐
│ content script           │ ──────────────▶ │ background (SW)      │ ──────────────▶ │ offscreen document     │
│  • rules (sync)          │  detectContext  │  • routes messages   │ offscreenDetect │  • Firebase AI Logic   │
│  • highlight + badge     │ ◀────────────── │  • ledger (only      │ ◀────────────── │  • Gemini Nano         │
│  • mask, restore         │                 │    writer)           │                 │    ONLY_ON_DEVICE      │
│  • vault (memory only)   │                 │  • Tier 2 scripts    │                 └────────────────────────┘
└──────────────────────────┘                 └──────────────────────┘
                                                     ▲ storage (settings, counts)
                                             ┌──────────────────────┐
                                             │ side panel (React)   │  Firebase AI directly:
                                             │  setup, ledger, sites│  initializeDeviceModel (needs click),
                                             │  detectors, rewrite  │  safe rewrite (PREFER_ON_DEVICE)
                                             └──────────────────────┘
```

**Why an offscreen document?** The Prompt API (`LanguageModel`) is exposed to window contexts only, not to the service worker. The background creates the document on demand and closes it after 5 idle minutes.

## Source layout

| Path | What | Depends on |
|---|---|---|
| `src/core/` | Detectors, scan engine, masking vault. Pure TypeScript | nothing |
| `src/lib/` | Sites, storage items, message protocol, Firebase AI | `core`, browser APIs |
| `src/content/` | DOM: editor adapter, text↔DOM map, highlights, badge, restorer, guard | `core`, `lib` |
| `src/entrypoints/` | WXT entrypoints — thin wiring only | everything |
| `tests/fixtures/` | Labelled sample set | — |
| `tests/e2e/` | Playwright tests against a fake chat page | built extension |

Rule: `core` never imports from `lib`, `content` or browser APIs. That keeps detection testable and portable.

## Detection pipeline

1. **Rules** (`core/engine.ts`) run on every change (60 ms debounce). Regexes are cloned per scan, validated by checksums (Verhoeff, Luhn) or nearby words, and overlaps are resolved by detector priority.
2. **On-device AI** runs after a 900 ms pause. The text sent to Nano has rule findings already replaced, so the model never sees IDs or secrets. Text is chunked to stay under Nano's 9,216-token limit; results are cached per chunk.
3. **Verification** (`verifyAiCandidates`): every model item must appear verbatim in the text, have a known type, and not overlap a rule finding. Model-written reasons are scrubbed of the value.
4. **AI check mode** (`settings.aiMode`, side panel): `on_device` (default) is fail-closed — if Nano is unavailable the guard shows "AI check off — rules only"; the model is `ONLY_ON_DEVICE` and `detect.ts` rejects any result whose `inferenceSource` isn't on-device. `hybrid` uses Nano when ready, else the cloud model; `cloud` always uses the cloud model. Every cloud check first goes through `scrubRuleValues()` (rule values → `[TYPE]`, refused if any remain), then `makeDecoy()` (`src/core/decoy.ts`: digits randomised, capitalised words swapped for same-length fakes; spans map back 1:1 by offset), is counted as `cloudScans` in the ledger, and is labelled "AI check: cloud" / "Cloud AI" in the badge.

## Editors

Input detection is generic: any focused `<textarea>`, text `<input>` or `contenteditable`. Site adapters (`lib/sites.ts`) only supply reply selectors for restore.

- **Underline**: CSS Custom Highlight API — no DOM changes, so React/ProseMirror/Quill aren't disturbed.
- **Mask**: select the range, then `document.execCommand('insertText')`, which editors handle as user input (undo works). If the editor refuses, the badge offers "Copy masked text".
- **Restore**: after a reply stops changing for 600 ms, placeholders known to this tab's vault are replaced by a `<span data-dpg-reveal>` whose closed shadow root holds the real value.

## Privacy invariants

| Invariant | Enforced in |
|---|---|
| Values never persisted | `lib/storage.ts` stores settings, counts and types only |
| Values never logged | No logging of text anywhere; Biome warns on `console.log` |
| Detection never in cloud (default `on_device` mode) | `ONLY_ON_DEVICE` + availability pre-check + `inferenceSource` check |
| Rule values never in cloud (all modes) | `scrubRuleValues()` before cloud detection; `assertMasked()` before rewrite/explain |
| Cloud only gets masked text | `assertMasked()` in `lib/ai/assist.ts` runs rules and refuses on any hit |
| Only our extension can call the AI | Background checks `sender.id` |
