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
3. **Verification** (`verifyAiCandidates`): every model item must appear verbatim in the text and not overlap a rule finding. The model writes only `text` + a free `label` (fewer tokens = faster); the type comes from the label on-device (`core/label-type.ts`). Labels are letters only and never contain the value. Model-written reasons are scrubbed of the value.
4. **AI check mode** (`settings.aiMode`, side panel): `hybrid` (default) runs the smart switch (`lib/ai/router.ts`) in the background before each check — Nano state, CPU load (`chrome.system.cpu`), memory in use (`chrome.system.memory`), whether Nano is already loaded, and the watchdog's back-off state — then tells the offscreen page to run `hybrid` (Nano, cloud on error) or `cloud`. A watchdog (`pressureStep()`, run by the background on each check, each side-panel poll, and a 10 s `pressureTick` from the offscreen page while Nano is loaded) frees Nano by closing the offscreen page when free memory ≤ 1 GB (Chromium's moderate pressure level) or CPU ≥ 80% on two samples in a row, after any running check finishes; it allows Nano back after a calm minute (≥ 4 GB free, CPU < 50%). Sources for the numbers are in the README. State lives in `storage.session` (`pressure`). The reason travels back as `route` and shows in the badge and side panel. `on_device` is fail-closed — if Nano is unavailable the guard shows "AI check off — rules only"; the model is `ONLY_ON_DEVICE` and `detect.ts` rejects any result whose `inferenceSource` isn't on-device. `hybrid` uses Nano when ready, else the cloud model; `cloud` always uses the cloud model. Every cloud check first goes through `scrubRuleValues()` (rule values → `[TYPE]`, refused if any remain), then `makeDecoy()` (`src/core/decoy.ts`: digits randomised, capitalised words swapped for same-length fakes; spans map back 1:1 by offset), is counted as `cloudScans` in the ledger, and is labelled "AI check: cloud" / "Cloud AI" in the badge.

5. **Hybrid fallbacks** (background): if the switch picked the cloud and the cloud call fails, Nano runs instead when it is ready and free memory is above the give-way level. Offline with memory pressure and Nano not loaded → rules only. Texts of 3+ chunks go to the cloud. Queued Nano chunks from an older check are skipped (`superseded`) when a newer check starts, and don't trigger the cloud fallback.
6. **Remote Config** (`lib/ai/remote-config.ts`): the offscreen page and side panel fetch Remote Config (hourly at most), validate ranges, and save `Tuning` (thresholds + cloud model) to `storage.local`. The background passes those limits to `decideRoute()` / `pressureStep()`; model caches are keyed by the cloud model name.
7. **What the cloud saw**: cloud results carry the decoy text (≤ 2,000 chars, no real values) back to the badge.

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
| Detection never in cloud (`on_device` mode) | `ONLY_ON_DEVICE` + availability pre-check + `inferenceSource` check |
| Rule values never in cloud (all modes) | `scrubRuleValues()` before cloud detection; `assertMasked()` before rewrite/explain |
| Cloud only gets masked text | `assertMasked()` in `lib/ai/assist.ts` runs rules and refuses on any hit |
| Only our extension can call the AI | Background checks `sender.id` |
