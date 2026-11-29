# Data Privacy Guard — Plan

Working name. Final name decided later.

On-device privacy guard for AI chats. A Chrome extension that warns users before they share sensitive data (IDs, financial details, secrets, personal context) with AI chatbots and other sites. It detects on the device and masks with one click. Raw data never goes to the cloud.

Target: #BuildHybridAI 2026 (Firebase AI Logic hybrid inference). Deadline Nov 30, 2026, 2:00pm PST.

---

## 1. Hackathon conditions

| Condition | How we meet it |
|---|---|
| Firebase AI Logic hybrid inference | All AI calls go through the `firebase/ai` SDK, imported and called in code |
| Phone app or extension (not a website) | Chrome extension (Web/Chrome category) |
| On-device Gemini model | Gemini Nano in Chrome through the Prompt API, used by Firebase AI Logic |
| App Check | Required. Debug token for the demo, never committed |
| Repo | Public, open-source license (Apache-2.0), setup instructions |
| Demo video | 3 min or less, on YouTube, in English, showing it running in Chrome |

---

## 2. Technical facts (from Firebase and Chrome docs, Nov 29, 2026)

| Fact | Effect on design |
|---|---|
| On-device needs Chrome desktop 139+ with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` enabled. Firebase JS SDK 12.5.0+ | Setup step in README. Dev machine has Chrome 156 |
| Hardware: 22 GB free disk; GPU with >4 GB VRAM, or 16 GB RAM and 4+ cores. macOS 13+ | Dev Mac (M1 Pro, 16 GB RAM, 44 GB free) should qualify. Not yet tested |
| Nano languages: English, Japanese, Spanish, German, French only | Nano can't reliably detect Telugu or Hindi names. Indian IDs are handled by rules |
| On-device inputs: text, and images (JPEG, PNG). Structured JSON output supported | Nano can classify text and images and return findings as JSON |
| On-device does single-turn prompts only, no chat. Max 9,216 tokens | Long pastes must be split into chunks |
| `ONLY_ON_DEVICE` throws if Nano isn't available | This gives us fail-closed behavior |
| Each response reports `inferenceSource`: `ON_DEVICE` or `IN_CLOUD` | Powers the privacy ledger |
| First model load needs a user click (`initializeDeviceModel()`) | One-time "Enable on-device AI" button |
| Default cloud model: `gemini-3.5-flash-lite` | Used only for already-masked text |
| Not supported on-device: chat, tools/function calling, PDFs, audio, video | Keep on-device tasks single-shot |

---

## 3. Decisions so far

| Item | Decision |
|---|---|
| Behavior | **Warn, never block.** Underline items, show a badge, offer one-click "Mask all". Enter always sends |
| Replies | **Restore** real values on screen from a local map. The chatbot only ever sees placeholders |
| Detection | Rules always run. Nano runs with `ONLY_ON_DEVICE`. **Fail-closed: detection never falls back to cloud** |
| Cloud use | Only for text that is already masked (safe rewrite, explain risk) |
| Pitch | General privacy guard. "Currently tested for Indian IDs" |
| Sites | Tier 1 and Tier 2 (see section 5) |

---

## 4. What we detect

| Group | Items | Method |
|---|---|---|
| Indian IDs | Aadhaar (Verhoeff checksum, also masked `XXXX XXXX 1234`), PAN, voter ID, passport, GSTIN | Rules |
| Financial | Card number (Luhn), bank account (near words like "account", "a/c"), IFSC, UPI ID | Rules |
| Contact | Phone (Indian), email | Rules |
| Developer secrets | API keys (OpenAI, Anthropic, Google, AWS, GitHub, Slack, Stripe), JWTs, private keys, DB connection strings, `password=` / `token=` values | Rules |
| Context | Person names, addresses, salary, medical details, client or company-confidential details | Nano (English only) |
| Images | Aadhaar, PAN, passbook, ID card photos: numbers, names, face | Nano for document type + OCR for positions (see open question 1) |

---

## 5. Sites

| Tier | Sites | Features | Permission |
|---|---|---|---|
| Tier 1 (on by default) | ChatGPT, Gemini, Claude, Perplexity, Microsoft Copilot, DeepSeek | Warn, mask, restore replies | Asked at install |
| Tier 2 (user turns on per site) | Any other site: WhatsApp Web, Gmail, GitHub, Stack Overflow, forms, etc. | Warn and mask only | Asked when user turns the site on (optional host permissions) |

Reason for tiers: asking for "all sites" at install shows a scary Chrome warning and gets stricter Web Store review.

Demo focus: ChatGPT (ID + personal context) and a GitHub issue (API key).

---

## 6. Feature flows

### Flow 1 — Text typed or pasted (main flow)
1. User types or pastes into a chat box.
2. **Rules** run instantly.
3. **Nano** (`ONLY_ON_DEVICE`) checks context in the background after typing pauses. It returns findings as JSON. Each finding is checked against the actual text before use.
4. Sensitive items are underlined, and a badge shows "3 sensitive items".
5. User clicks the badge to see the list: type, where it came from (rule or on-device AI), and why.
6. Actions: **Mask all**, mask one, ignore one, or ignore all for this message.
7. Masking replaces each value with a placeholder such as `[AADHAAR_1]`. The real value is stored only in local memory for that tab.
8. Enter always sends (warn, don't block).

### Flow 2 — Restoring replies (Tier 1 sites only)
1. Chatbot reply contains `[AADHAAR_1]`.
2. The extension shows the real value in place, highlighted, so the user can read it naturally.
3. Only the screen changes. The chatbot and its servers never had the real value.
4. The map is cleared when the tab closes.

### Flow 3 — Images (if included in v1)
1. User pastes or uploads an image on a supported site.
2. The extension intercepts it before upload.
3. Nano (on-device, image input) identifies the document type (Aadhaar, PAN, passbook, other) and which fields are sensitive.
4. OCR (Tesseract in the browser) finds each number or name's position. Nano can't reliably return coordinates.
5. Black boxes are drawn over the sensitive fields, and optionally over the face photo.
6. User previews the masked image. On confirm, only the masked copy is used.

### Flow 4 — No Nano available (fail-closed)
- Rules still run. Status shows "AI check off — rules only".
- Detection never falls back to the cloud.
- For images: OCR + rules mask the numbers. No document-type check.

### Flow 5 — Hybrid features (on masked text only)
- **Safe rewrite:** Rewrites the masked prompt so the chatbot still understands it. `PREFER_ON_DEVICE`; the cloud is allowed because the data is already clean.
- **Explain risk:** "Why is this sensitive?" Same rule.
- This shows the deliberate split: raw data on-device only, clean data can use the cloud.

---

## 7. Side panel (main screen)

| Section | Content |
|---|---|
| Setup | "Enable on-device AI" button, download progress, Nano status (ready / downloading / unavailable) |
| Privacy ledger | Items caught, on-device scans, cloud calls, and "0 raw values sent to cloud" |
| Recent events | Types only, never the values (for example, "AADHAAR masked on chatgpt.com") |
| Sites | Tier 1 list, add a Tier 2 site |
| Detectors | Turn groups on or off |
| Safe rewrite | Paste text, see masked version, get a rewrite |

---

## 8. Firebase products

| Product | Use |
|---|---|
| AI Logic (hybrid) | Nano detection (`ONLY_ON_DEVICE`), safe rewrite and explain (`PREFER_ON_DEVICE`) |
| App Check | Required. Debug token for development and demo |
| Remote Config (optional) | Push new detector patterns without an extension update |

---

## 9. Privacy rules for the extension itself
- Real values never leave the device. Never logged, never stored on disk.
- Placeholder maps live in memory per tab only.
- The ledger and event list store types and counts, never values.
- Cloud calls only ever contain masked text.
- No analytics or tracking.

---

## 10. Open questions
1. **Images in v1, or text first?** Images add OCR (a few MB) and fragile upload interception.
2. **Final name.**
3. **Remote Config** in v1, or later?
4. **Existing `../naqaab/` folder** (early scaffold with `src/rules.ts` draft and installed packages): reuse or delete?

---

## 11. Risks
- Chat-box interception can break when ChatGPT, Gemini or Claude change their page structure.
- Nano detection quality on real prompts is untested. Rules carry ID detection.
- Nano doesn't support Indian languages, so Indic name detection is out for now.
- Crowded space. Our differences must be clear in the demo: fail-closed hybrid inference, image masking, Indian IDs + developer secrets in one tool.
- Hardware requirements (22 GB disk, 16 GB RAM) exclude many users' machines.
- App Check in an extension: production attestation is unclear. Debug token is fine for the hackathon.

---

## 12. Next steps
1. Settle the open questions.
2. Write the technical spec: components, messages between content script / side panel / background, edge cases.
3. Write a test set: about 20 samples (IDs, secrets, names, clean text).
4. Then build.
