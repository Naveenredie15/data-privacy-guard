import path from 'node:path';
import { type BrowserContext, test as base, chromium } from '@playwright/test';

const EXTENSION_PATH = path.resolve(import.meta.dirname, '../../dist/chrome-mv3');

/** Fake chat page served in place of chatgpt.com so the Tier 1 content script runs. */
export const CHAT_PAGE = `<!doctype html><html><body>
<main>
  <div id="history"></div>
  <div id="prompt-textarea" contenteditable="true" style="min-height:60px;border:1px solid #ccc;margin-top:120px"><p></p></div>
  <textarea id="plain" style="margin-top:20px"></textarea>
  <button id="send">Send</button>
</main>
<script>
  // Simulates a chatbot: echoes the user's (masked) text back in an assistant reply.
  document.getElementById('send').addEventListener('click', () => {
    const box = document.getElementById('prompt-textarea');
    const text = box.innerText.trim();
    if (!text) return; // like real chat sites: nothing to send
    const reply = document.createElement('div');
    reply.setAttribute('data-message-author-role', 'assistant');
    reply.textContent = 'You said: ' + text;
    document.getElementById('history').append(reply);
    box.innerHTML = '<p></p>';
  });
</script>
</body></html>`;

export const test = base.extend<{ context: BrowserContext }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await context.route('https://chatgpt.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: CHAT_PAGE }),
    );
    await use(context);
    await context.close();
  },
});

export const expect = test.expect;
