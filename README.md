# Data Privacy Guard

On-device privacy guard for AI chats. A Chrome extension that warns you **before** you share IDs, financial details, secrets or personal context with a chatbot, masks them in one click, and shows the real values back to you in the reply — while the chatbot only ever sees placeholders.

**The cloud sees the shape of your message, never its secrets.** Rules and Gemini Nano check your text on this device. When Nano isn't available (or you pick Cloud mode to save memory), the cloud model checks a **decoy copy** built on-device: every digit randomised, every name and place swapped for a fake of the same length. The cloud marks *where* the sensitive parts are; the device maps those positions back to your real text.

Built with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) for #BuildHybridAI 2026.

## What it does

| Step | What happens |
|---|---|
| Type or paste | Rules check instantly; Gemini Nano checks for names, addresses, salary, medical details after you pause |
| Warn | Sensitive text is underlined and a badge shows "3 sensitive items". You can still send — it warns, never blocks |
| Mask | One click replaces values with placeholders like `[AADHAAR_1]` |
| Restore | On supported AI chats, placeholders in replies are shown as your real values — on your screen only |

### What it detects

| Group | Items | How |
|---|---|---|
| Indian IDs | Aadhaar (Verhoeff checksum, also `XXXX XXXX 1234`), PAN, voter ID, passport, GSTIN | Rules |
| Financial | Card number (Luhn), bank account (near "account", "a/c"), IFSC, UPI ID | Rules |
| Contact | Indian phone, email | Rules |
| Developer secrets | OpenAI, Anthropic, Google, AWS, GitHub, Slack, Stripe keys; JWTs; private keys; DB URLs; `password=` values | Rules |
| Personal context | Names, addresses, salary, medical, confidential business details, other ID/account numbers (English) | Gemini Nano, on-device only |

### Sites

| Tier | Sites | Features |
|---|---|---|
| 1 — on by default | ChatGPT, Gemini, Claude, Perplexity, Microsoft Copilot, DeepSeek | Warn, mask, restore replies |
| 2 — you add them | Any site (Gmail, GitHub, WhatsApp Web, …) from the side panel | Warn, mask |

## Decoy check: why the cloud is safe to use

| | Text |
|---|---|
| You type | `Send 20000 to my account 3021 4567 89, ATM card 5241 8890 1123 7765 pin 4432. Ask Meera Iyer in Chennai, she has diabetes.` |
| Cloud receives | `Send 68232 to my account 2048 9527 64, ATM card 3750 5507 1358 2745 pin 8214. Ask Kegas Kagu in Labovom, she has diabetes.` |
| Cloud answers | account, card, PIN, name, place, medical — as spans in the decoy |
| Device maps back | Underlines `3021 4567 89`, `5241 8890 1123 7765`, `4432`, `Meera Iyer`, `Chennai`, `diabetes` |

Rules miss numbers with no fixed format (an account number with a space in the middle, an ATM PIN). Finding them needs AI that reads context. The decoy keeps the context ("my account", "pin") and the shape, and throws away the values. Code: `src/core/decoy.ts`.

## How the hybrid split works

| Task | Sees | Firebase mode | Cloud fallback |
|---|---|---|---|
| Context detection — On-device (default) | Text with rule values replaced (on-device) | `ONLY_ON_DEVICE` | **Never** — if Nano is missing, it fails closed to rules only |
| Context detection — Hybrid | Nano: same. Cloud: **decoy** only | Nano if ready, else `ONLY_IN_CLOUD` | Yes, when Nano is missing or errors |
| Context detection — Cloud | **Decoy** only | `ONLY_IN_CLOUD` | Always cloud; Nano is never loaded (saves memory) |
| Safe rewrite | Masked text | `PREFER_ON_DEVICE`; "Cloud first" → `PREFER_IN_CLOUD`; Cloud mode → `ONLY_IN_CLOUD` | Yes — after a rules check confirms no raw values remain. Cloud mode never falls back to Nano |
| Explain risk | Data type name only | `PREFER_ON_DEVICE`; Cloud mode → `ONLY_IN_CLOUD` | Yes. Cloud mode never falls back to Nano |

Every response's `inferenceSource` is recorded in the side panel's privacy ledger (counts only).

## Setup

### Requirements

- Chrome desktop **139+**
- For on-device AI: 22 GB free disk; GPU with >4 GB VRAM, or 16 GB RAM and 4+ CPU cores ([details](https://developer.chrome.com/docs/ai/prompt-api))
- Node 22+ and pnpm (`corepack enable` or `npm i -g pnpm`)

The extension works without on-device AI or Firebase — rules still run.

### 1. Build

```bash
pnpm install
cp .env.example .env.local   # optional: fill in Firebase values (step 2)
pnpm build                   # output: dist/chrome-mv3
```

For development with hot reload: `pnpm dev`.

### 2. Firebase (for on-device AI and hybrid features)

1. Create a Firebase project and add a **Web app**. Copy its config into `.env.local`.
2. In the console, open **AI Logic** and enable the Gemini Developer API.
3. **App Check** is enforced for AI Logic. Extensions can't load reCAPTCHA (Manifest V3 forbids remote code), so for development:
   - Set `WXT_APPCHECK_DEBUG_TOKEN` in `.env.local` to a UUID you create.
   - Register that token under **App Check → Apps → Manage debug tokens**.
   - Never commit the token or ship a store build with it.

### 3. Enable Gemini Nano

1. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, set **Enabled**, restart Chrome.
2. Load the extension: `chrome://extensions` → Developer mode → **Load unpacked** → `dist/chrome-mv3`.
3. Click the toolbar icon to open the side panel → **Enable on-device AI**. The one-time download needs this click.

## Development

| Command | Does |
|---|---|
| `pnpm dev` | Run with hot reload in a fresh Chrome profile |
| `pnpm build` / `pnpm zip` | Production build / store zip |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:e2e` | Builds, then loads the extension in Chromium and tests a fake chat page (Playwright) |
| `pnpm lint` / `pnpm lint:fix` | Biome lint + format |
| `pnpm typecheck` | TypeScript |
| `pnpm check` | All of the above |

First run of e2e tests: `pnpm exec playwright install chromium`.

### Stack

| Area | Choice | Why |
|---|---|---|
| Extension framework | [WXT](https://wxt.dev) | Most actively maintained MV3 framework; file-based entrypoints, Vite, HMR |
| UI | React 19 + Tailwind CSS 4 (side panel); plain DOM in a shadow root (in-page badge) | Keeps the content script small (~45 KB) and fast |
| AI | Firebase AI Logic (`firebase/ai`) | Hybrid on-device / cloud with one API |
| Validation | Zod | Model output is untrusted |
| Messaging / storage | `@webext-core/messaging`, `@wxt-dev/storage` | Typed messages and storage items |
| Quality | TypeScript (strict), Biome, Vitest, Playwright | One fast tool each |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit, and [CONTRIBUTING.md](CONTRIBUTING.md) to add a detector.

## Privacy

- Sensitive values are kept only in memory, per tab. They are never written to storage, logged or sent anywhere.
- The placeholder map is cleared when the tab closes.
- The ledger and event list store types and counts only.
- Restored values are drawn inside a closed shadow root, so the chat site's scripts can't read them back.
- No analytics, no tracking, no remote code.

## Known limits

- Site redesigns can break reply restore (input detection is generic and keeps working).
- In a plain `<textarea>`, text can't be underlined; the badge still shows.
- Gemini Nano supports English, Japanese, Spanish, German and French only. Indian-language names aren't detected yet.
- App Check has no production attestation for extensions yet; the debug token is for development and demos.
- Images are not scanned yet.

## License

[Apache-2.0](LICENSE)
