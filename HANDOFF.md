# Handoff — Data Privacy Guard

Updated Nov 29, 2026, ~2:30pm IST. **Deadline: Nov 30, 2026, 2:00pm PST = Dec 1, 3:30am IST** (#BuildHybridAI).

## Current state

| Area | Status |
|---|---|
| Rules detection (IDs, financial, contact, secrets) | Done, unit-tested (70 tests) |
| Underline, badge, mask, ignore, restore replies | Done, tested in Chromium against a fake chatgpt.com page (4 e2e tests) |
| Fail-closed ("AI check off — rules only") | Done, e2e-tested |
| Firebase project `data-privacy-guard` | **Done.** One Web app "Data Privacy Guard extension"; config in `.env.local` (gitignored) |
| Gemini Developer API (AI Logic) | **Enabled.** Leave "Agent Platform Gemini API" (Vertex, paid) off |
| App Check debug token | **Registered** in console; value in `.env.local`. Enforcement off |
| Extension loaded in Chrome from `dist/chrome-mv3` | **Done** |
| Gemini Nano | **Installed and working** — on-device detection confirmed on chatgpt.com (Nov 29) |
| Model memory lifecycle | **New, not tried in a real browser.** Unloads 60–90 s after no protected site is the active tab, or after 5 min without checks (`chrome.alarms`). Side panel shows "Model in memory" + **Free memory now** |
| Nano detection | **Works** on real Nano |
| Explain risk, Mask+restore live, Safe rewrite (cloud), auto-unload | **All work** on chatgpt.com (checks 1–6 passed, Nov 29) |
| Send hold (new) | Enter (Tier 1 only) or a send-button click is held until Nano has **finished** checking that exact text (no 3 s cutoff; waits for a running check instead of restarting). Nothing new → send replayed (clicks the site's send button). New items → not sent, panel opens. Check failed → not sent, "press send again to send with rules only". Nano not installed → no hold (badge already says rules only). e2e covers replay + no double send; **Nano paths not yet tried on real sites** (`src/content/guard.ts` send hold, `src/content/send-button.ts`) |
| Cloud path (new) | Safe rewrite has "On-device first / Cloud first". Cloud first = `PREFER_IN_CLOUD` → `gemini-3.5-flash-lite` with App Check. **Cloud call never confirmed working yet** — label must read "cloud, masked text only" and ledger "Cloud calls" +1 |
| AI check mode + decoy (new) | Side panel → "Where the AI check runs": On-device only (default) / Hybrid / Cloud. Cloud checks get a **decoy** (`src/core/decoy.ts`): random digits, fake same-length names; spans mapped back on-device. Pitch: *"The cloud sees the shape of your message, never its secrets."* Badge "AI check: cloud" + "Cloud AI" chips; ledger "0 real values sent to the cloud". **Cloud never run against real Firebase yet.** Known gaps: lowercase names and unusual words pass through unchanged |
| Fixes after live test | Lowercase PAN/GSTIN; new AI type `ID_NUMBER` (+ codes with digits labelled name/address are relabelled); badge groups repeats of one value (×N). **Not yet re-checked in Chrome** |
| Tier 2 sites | Written, **not tested** |
| Images | Not started (deferred) |
| Git | Public repo https://github.com/Naveenredie15/data-privacy-guard. All pushed, CI green |

## Run it

```bash
cd /Users/naveenreddy/Documents/Naveen/data-privacy-guard
p(){ npx -y pnpm@12.23.0 "$@"; }  # global pnpm is broken; zsh needs a function, not an alias with spaces
p install
p build                          # → dist/chrome-mv3
p test                           # unit
p exec playwright test           # e2e (needs a build first)
```

Load: `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome-mv3`. After every build, click reload on the extension.

## Next steps (in order)

### 1. Cleanup — done
- [x] Deleted `tests/e2e/debug.spec.ts`, replaced `OWNER`, first commit, public repo, CI green.
- [x] Build output renamed `.output/` → `dist/` (hidden folder was not selectable in the macOS picker).

### 2. Firebase + Nano (blocking)
- [x] Firebase project + Web app, config in `.env.local`.
- [x] AI Logic → Gemini Developer API enabled.
- [x] Debug token registered under App Check → Apps → Data Privacy Guard extension.
- [x] Extension loaded.
- [x] Pushed; CI green.
- [x] Nano installed; on-device AI check works.
- [x] `p build`, reload the extension, open side panel → status "Ready — on-device".
- [x] Verify on https://chatgpt.com, in order (don't press Enter until step 4):

| # | Do | Expected | Proves |
|---|---|---|---|
| 1 | Type `My Aadhaar is 2341 2341 2346` | Red underline, badge "Rule" | Rules on a live site |
| 2 | Type `Meera Iyer from Chennai has diabetes` | Amber underlines, badge "AI check: on-device", ledger "On-device AI calls" +1 | Nano detection |
| 3 | Badge → **Why risky?** | Text appears | Explain risk |
| 4 | **Mask all** → Enter | ChatGPT sees `[AADHAAR_1]`; reply shows real values in green | Mask + restore |
| 5 | Side panel → **Safe rewrite** | Rewrite + "on-device"/"cloud" label | Cloud path + App Check |
| 6 | Side panel while typing, then switch to another site ~1.5 min | 🟠 "Model in memory" → ⚪ "Model not in memory" | Auto-unload works |

- [ ] Check on a fresh Chrome profile whether `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` is actually needed (reportedly on by default for extensions since Chrome 138; we require 139). If not needed, drop the flag step from README.

**Most likely failures and where to look**

| Symptom | Likely cause | File |
|---|---|---|
| Status stuck "Unavailable" in badge but "Ready" in side panel | Prompt API not exposed in the offscreen document | `src/entrypoints/background.ts` (`ensureOffscreen`), `src/lib/ai/status.ts`. Fallback: run detection in the side panel when it is open |
| Nano returns junk / empty items | `responseConstraint` schema format or prompt | `src/lib/ai/prompts.ts`, `src/lib/ai/models.ts` |
| Cloud calls fail with 401/403 | App Check token not registered or not picked up (rebuild after editing `.env.local`) | `src/lib/ai/firebase.ts` |
| Download never starts | `initializeDeviceModel` needs a real click; check disk/RAM requirements | `src/entrypoints/sidepanel/components/AiSetup.tsx` |
| Model never shows "not in memory" | Alarm not firing, or a protected tab is still active in another window | `checkOffscreenIdle()` in `background.ts` |

### 2b. Optional improvements discussed (do only if time allows, after step 3)

| Item | Why | Size |
|---|---|---|
| Warm up Nano when a protected site opens | Cuts first-check delay (est. 3–10 s) | Small; costs memory |
| Show AI check duration in side panel events | Real latency numbers for README/video | Small |
| Welcome tab on install with one "Turn on AI protection" button | One-click setup; Chrome requires a click to download, no way to make it zero-click | 30–45 min |

Decided not to do: forcing a smaller model (Prompt API has no model choice), Gemma 4 via Canary flag (unstable, judges use stable Chrome with Nano), bundling our own model (rules require all AI through Firebase AI Logic), more accurate memory status labels (user said current is fine).

### 3. Test on live sites — done (user call, Nov 29)
Only ChatGPT was tested live. User decided the other sites are covered by it. Risk: reply-restore selectors for Perplexity, Copilot, DeepSeek are still guesses.

For each Tier 1 site, check: badge appears, Mask all works, Enter still sends, reply restore shows real values.

| Site | Typing/mask | Restore | Notes |
|---|---|---|---|
| ChatGPT | ☐ | ☐ | Demo site — must work |
| Gemini | ☐ | ☐ | Quill editor |
| Claude | ☐ | ☐ | ProseMirror |
| Perplexity, Copilot, DeepSeek | ☐ | ☐ | Reply selectors are guesses |

- If restore selectors are wrong: inspect the reply element and update `replySelectors` in `src/lib/sites.ts`.
- If restore breaks the page (React errors after streaming): increase `QUIET_MS` in `src/content/restorer.ts`, or limit restore to finished messages.
- Add GitHub as a Tier 2 site from the side panel, reload a GitHub issue page, paste a fake API key (demo flow 2).

### 4. Demo video (≤3 min, YouTube, English)
Suggested script:
1. (0:00) Problem: people paste Aadhaar, PAN, API keys into chatbots.
2. (0:20) ChatGPT: paste a prompt with Aadhaar + a person's medical detail → red underlines (rules) + amber (Nano) → badge list showing "Rule" vs "On-device AI".
3. (0:50) Mask all → send → reply shows real values restored, highlighted green. Explain the chatbot only saw `[AADHAAR_1]`.
4. (1:30) Switch to Cloud mode → show the decoy idea (README table): account number with a space + ATM PIN caught via cloud, which only saw random digits and fake names.
5. (1:50) Side panel: Safe rewrite (masked text → hybrid model, shows on-device vs cloud) + ledger "0 raw values sent to cloud".
6. (2:20) GitHub issue + API key (Tier 2).
7. (2:40) Architecture slide: raw data on-device only, clean data may use cloud.

Use fake data only (samples in `tests/fixtures/samples.ts`; valid fake Aadhaar: `2341 2341 2346`).

### 5. Submission
- [ ] Devpost written description (what it does, how hybrid is used, why detection is on-device only).
- [ ] Devpost criteria: Technological implementation (use of hybrid inference), Quality of idea, Design/completeness, Impact. Deadline Nov 30 5:00pm EST = 2:00pm PST.
- [x] Repo public, README setup steps verified from a clean clone (install, build, 72 tests pass; no `.env.local` → rules only).
- [x] Confirmed `.env.local` is not committed.
- [ ] Submit repo link + YouTube link before 2:00pm PST.

## After the hackathon

| Item | Notes |
|---|---|
| Image masking (plan Flow 3) | Nano image input + Tesseract for positions |
| Remote Config for detector patterns | Plan section 8 |
| Production App Check | No extension attestation provider yet; needs a backend-issued custom token |
| Underlines in `<textarea>` | Needs a mirror overlay; badge only for now |
| Indic names | Nano doesn't support Indian languages |
| Web Store submission | Justify `DOM_PARSER` offscreen reason; privacy policy page |
| Open tabs after adding a Tier 2 site | Inject with `scripting.executeScript` instead of requiring reload |

## Key files

| Path | What |
|---|---|
| `PLAN.md` | Original product plan (unchanged) |
| `docs/ARCHITECTURE.md` | Contexts, pipeline, privacy invariants |
| `src/core/detectors/*` | Rule detectors — add new ones here |
| `src/core/engine.ts` | Scan + AI result verification |
| `src/content/guard.ts` | In-page orchestrator |
| `src/lib/ai/*` | Firebase setup, models, prompts, detect, assist |
| `src/entrypoints/background.ts` | Message routing, offscreen lifecycle, ledger, Tier 2 |
| `tests/fixtures/samples.ts` | Labelled test set |

## Decisions already made (don't reopen without reason)
- Text only for v1; images deferred.
- AI check mode (side panel): On-device only (default, fail-closed) / Hybrid / Cloud — user decision Nov 29. Rule-detected values never go to the cloud in any mode (`scrubRuleValues()` in `src/lib/ai/detect.ts`, `assertMasked()` in `src/lib/ai/assist.ts`).
- Badge uses an open shadow root (the page already has that text); restored values use a closed root.
- Nano runs in an offscreen document because the Prompt API isn't available in service workers.
- Name stays "Data Privacy Guard" until a final name is picked.
