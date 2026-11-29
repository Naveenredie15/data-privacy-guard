# Data Privacy Guard — #BuildHybridAI 2026 submission

**Platform:** Web (Chrome extension) · **Firebase:** AI Logic (hybrid inference, Gemini Nano + Gemini cloud), App Check, Remote Config · **License:** Apache-2.0

> **The cloud sees the shape of your message, never its secrets.**

## Inspiration

India now has about 100 million weekly ChatGPT users, OpenAI's second-largest market ([TechCrunch, Feb 2026](https://www.techcrunch.com/2026/02/15/india-has-100m-weekly-active-chatgpt-users-sam-altman-says/)). People paste their Aadhaar, PAN, bank account numbers, salary slips and medical reports into chatbots to get help with tax forms, loans and hospital bills. Developers paste API keys and database URLs to debug code. Studies of real business prompts find sensitive data in 4–9% of them ([Harmonic Security, via SiliconANGLE](https://siliconangle.com/2025/01/16/study-finds-nearly-one-ten-generative-ai-prompts-business-disclose-potentially-sensitive-data/)). Once sent, the data is out of your hands.

Most "PII guards" are regex lists. Regexes catch a PAN, but not "my account 3021 4567 89, ATM pin 4432", or "she lives at Flat 4B, MG Road and has diabetes". Catching those needs AI that reads context. But sending your text to a cloud AI to check whether it is private defeats the purpose.

## What it does

A Chrome extension that works on ChatGPT, Gemini, Claude, Perplexity, Copilot and DeepSeek (and any site you add):

| Step | What happens |
|---|---|
| Type | Rules (checksums: Verhoeff for Aadhaar, Luhn for cards) underline IDs, cards and API keys instantly, in red. After a pause, the AI check underlines addresses, salary, health details and odd-format numbers, in amber. |
| Warn | A badge says "3 sensitive items". Pressing Enter too fast? The send waits for the AI check to finish. It warns and never blocks. |
| Mask | One click replaces values with placeholders like `[AADHAAR_1]`. |
| Restore | The chatbot's reply shows your real values again, only on your screen (in a closed shadow root that the site's scripts can't read). |
| Prove it | A privacy ledger counts what was caught and masked, and where each AI check ran. It stores counts and types only, never values. |

A **practice chat opens on install**, with sample messages, so you can try the extension without a chatbot account.

## How we used Firebase AI Logic hybrid inference

| Task | Input | Firebase mode |
|---|---|---|
| Context check: On-device mode | Text with rule values already replaced | `ONLY_ON_DEVICE` + `inferenceSource` check. **Fails closed**: no Nano means rules only, never cloud |
| Context check: Hybrid (default) | Nano: scrubbed text. Cloud: **decoy** | Our **smart switch** picks per check (below); either side falls back to the other |
| Context check: Cloud mode | **Decoy** only | `ONLY_IN_CLOUD`; Nano never loads, saving memory |
| Safe rewrite | Masked text only | `PREFER_ON_DEVICE` / `PREFER_IN_CLOUD` / `ONLY_IN_CLOUD` |
| "Why risky?" | The data type name only | `PREFER_ON_DEVICE` (cloud-first when the switch says the device is busy) |

### 1. The decoy: cloud AI without sending your data

Before any cloud check, the extension builds a **decoy copy on the device**: every digit is randomised, every capitalised word is swapped for a fake word of the same length, and rule-detected IDs and keys become `[TYPE]`. Ordinary words stay, so the cloud model still understands the context ("my account", "pin", "has diabetes"). Every swap keeps the same length, so the spans the cloud marks in the decoy map back 1:1 to your real text, on your device.

| | |
|---|---|
| You type | `Send 20000 to my account 3021 4567 89, ATM pin 4432. My mother lives at Flat 4B, MG Road, Pune…` |
| Cloud receives | `Send 68232 to my account 2048 9527 64, ATM pin 8214. My mother lives at Gila 2A, MG Nedu, Buru…` |
| Your screen | Underlines `3021 4567 89`, `4432`, `Flat 4B, MG Road, Pune` |

The badge has a **What the cloud saw** button that shows the exact decoy that was sent. You don't have to take our word for it.

### 2. The smart switch: hybrid that respects your device

The SDK's `PREFER_ON_DEVICE` answers one question: is the model available? We also ask a second one: **would running a ~4 GB model right now slow down the apps you're using?** Before each check, the background reads `chrome.system.cpu` and `chrome.system.memory`:

- CPU ≥ 80%, free memory ≤ 1 GB (Chromium's own "moderate pressure" level), or less than 4 GB free to load the model → the cloud checks the decoy.
- Long text (3+ chunks) → cloud, because Nano would take several seconds per chunk.
- Offline → Nano. Offline with memory pressure → rules only.
- A **watchdog** frees Nano within 10 s if your apps need the memory or CPU back, waits for any running check to finish first, and only lets Nano return after a calm minute.
- If the cloud fails (rate limit, App Check, network), Nano takes over when memory allows. If Nano fails, the cloud takes over. Older queued checks are skipped when you keep typing.

The side panel shows this live: CPU and memory bars with the cut-off line, "Next check: On-device / Cloud (decoy)", and the reason.

### 3. Fast on-device checks

- **Session reuse:** Firebase's on-device adapter starts a new Nano session per request, so Nano re-reads the instructions every time. We give it a copy of a session that has already read them (the Prompt API's `clone()`). Firebase AI Logic still makes every call.
- **Less to write:** Nano returns only the value and its own label ("ATM PIN", "API token"); the device files the label under a category. Each distinct value is listed once.
- **No re-check when nothing new can appear:** deleting whole words or masking reuses the last check. Cutting part of a word, joining two words, or cutting a flagged value runs a new check.
- **Visible state:** the badge shows "AI checking…", "✓ Nothing sensitive", and how long each check took.

### 4. Firebase Remote Config + App Check

- **Remote Config** sets the cloud model name and every smart-switch threshold, so we can swap models or retune for real-world devices without a Chrome Web Store release. Values are range-checked, and in-app defaults apply offline.
- **App Check** protects AI Logic. MV3 forbids remotely hosted code, so reCAPTCHA can't load in an extension. We use a debug token for the demo (allowed by the rules) and document this.

### Privacy invariants, enforced in code

| Invariant | Where |
|---|---|
| Rule-detected values never reach the cloud, in any mode | `scrubRuleValues()` re-scans and refuses if anything remains |
| Cloud context checks only see a decoy | `makeDecoy()` in `src/core/decoy.ts` |
| Rewrite/explain only send masked text | `assertMasked()` refuses and counts blocked calls |
| Values are never stored or logged | Storage holds settings, counts and types only |
| On-device mode never touches the cloud | `ONLY_ON_DEVICE` + availability pre-check + `inferenceSource` check |

## How we built it

WXT (MV3) + TypeScript (strict), React 19 + Tailwind 4 side panel, a plain-DOM badge in a shadow root (content script ~48 KB), Zod for validating model output (model output is untrusted: every item must appear verbatim in the text), and the CSS Custom Highlight API for underlines, which never touches the chat site's DOM, so React/ProseMirror editors keep working. Gemini Nano runs in an offscreen document, because the Prompt API isn't exposed to service workers. Quality: Biome, 140 unit tests (Vitest), 7 end-to-end tests (Playwright) that load the built extension, and CI on every push. Built with Claude Code during the submission period.

## Challenges

- **Fail-closed vs helpful.** The SDK's hybrid fallback can't transform the input before it goes to the cloud, so for detection we route between an `ONLY_ON_DEVICE` model and an `ONLY_IN_CLOUD` model ourselves, with the decoy in between.
- **Mapping spans back.** Same-length replacements keep offsets identical, so cloud spans map back to real text without ever un-decoying anything in the cloud.
- **Memory.** Nano needs GBs. Loading it on a busy laptop made other apps stutter, which is why the smart switch and watchdog exist.
- **Editors.** Masking uses `execCommand('insertText')`, so undo works on ChatGPT's ProseMirror and Gemini's Quill.

## What's next

Scanning images and PDFs, Hindi and other Indian languages, letter-only secrets in the decoy, a production App Check attestation for extensions, and a Chrome Web Store release.

## Try it

1. From the [v0.1.0 release](https://github.com/Naveenredie15/data-privacy-guard/releases/tag/v0.1.0) → **Assets**, download **`data-privacy-guard-0.1.0-chrome.zip`** (not "Source code") and unzip it.
2. Open `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick the unzipped `data-privacy-guard-0.1.0-chrome` folder. Chrome desktop 139+.
3. The Try-it page opens by itself (no chatbot account needed). Click **Tax help** → badge → **Mask all** → **Send**: the reply shows the real values, while the "AI" only got `[PAN_1]`.
4. Try **Bank + health**: the AI check (Hybrid mode by default) finds items the rules can't, like "ATM PIN". After a cloud check, open **What the cloud saw** in the badge to see the decoy.
5. The release build works out of the box: cloud checks are enabled for judging. Gemini Nano is optional (22 GB free disk, GPU > 4 GB VRAM or 16 GB RAM); without it, Hybrid uses the cloud decoy check and rules always run.

All sample data is fake.
