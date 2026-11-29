import { expect, test } from './fixtures';

const badge = (page: import('@playwright/test').Page) => page.locator('dpg-badge');

/** Reads the text of the closed-shadow badge via its accessibility tree. */
async function badgeText(page: import('@playwright/test').Page) {
  return page.getByRole('button', { name: /sensitive item/ }).textContent();
}

test('detects, underlines, masks and restores in a contenteditable composer', async ({
  context,
}) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  await expect(badge(page)).toHaveCount(1); // content script injected

  const box = page.locator('#prompt-textarea');
  await box.click();
  await page.keyboard.type('My PAN is ABCPE1234F and card 4111 1111 1111 1111');

  await expect(page.getByRole('button', { name: /2 sensitive items/ })).toBeVisible();
  // Underlines use the CSS Custom Highlight API.
  const ranges = await page.evaluate(() => CSS.highlights.get('dpg-rule')?.size ?? 0);
  expect(ranges).toBe(2);

  await page.getByRole('button', { name: /2 sensitive items/ }).click();
  await page.getByRole('button', { name: 'Mask all' }).click();

  await expect(box).toHaveText('My PAN is [PAN_1] and card [CARD_NUMBER_1]');
  await expect(page.getByRole('button', { name: /sensitive item/ })).toHaveCount(0);

  // "Send": the fake bot echoes placeholders; the extension restores real values on screen only.
  await page.click('#send');
  const reply = page.locator('[data-message-author-role="assistant"]');
  await expect(reply.locator('[data-dpg-reveal]')).toHaveCount(2);
  // Page scripts can't read the restored value: it lives in a closed shadow root.
  const pageVisible = await reply.evaluate((el) => el.textContent);
  expect(pageVisible).not.toContain('ABCPE1234F');
  expect(pageVisible).not.toContain('[PAN_1]');
});

test('masks inside a plain textarea', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  const area = page.locator('#plain');
  await area.click();
  await page.keyboard.type('mail me at priya@example.co.in');
  await expect(page.getByRole('button', { name: /1 sensitive item/ })).toBeVisible();
  expect(await badgeText(page)).toContain('1 sensitive item');
  await page.getByRole('button', { name: /1 sensitive item/ }).click();
  await page.getByRole('button', { name: 'Mask', exact: true }).click();
  await expect(area).toHaveValue('mail me at [EMAIL_1]');
});

test('ignore hides an item for this message', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  await page.locator('#prompt-textarea').click();
  await page.keyboard.type('call 9876543210');
  await page.getByRole('button', { name: /1 sensitive item/ }).click();
  await page.getByRole('button', { name: 'Ignore', exact: true }).click();
  await expect(page.getByRole('button', { name: /sensitive item/ })).toHaveCount(0);
});

test('fails closed without Firebase/Nano: status says rules only', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  await page.locator('#prompt-textarea').click();
  await page.keyboard.type('Aadhaar 2341 2341 2346 for my mother Lakshmi');
  await page.getByRole('button', { name: /1 sensitive item/ }).click();
  await expect(page.getByText('AI check off — rules only')).toBeVisible({ timeout: 10_000 });
});

test('a fast send is held for the AI check, then replayed', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  await page.locator('#prompt-textarea').click();
  await page.keyboard.type('please summarise this note for me');
  // Enter before the AI check has run. The fake page has no Enter handler, so a
  // reply only appears if the guard held the send and replayed it via the button.
  await page.keyboard.press('Enter');
  const reply = page.locator('[data-message-author-role="assistant"]');
  await expect(reply).toHaveCount(1, { timeout: 5_000 });
  await expect(reply).toContainText('please summarise this note for me');
});

test('a fast click on send is held once, not sent twice', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://chatgpt.com/');
  await page.locator('#prompt-textarea').click();
  await page.keyboard.type('draft a reply to my landlord');
  await page.click('#send');
  await page.click('#send').catch(() => undefined);
  const reply = page.locator('[data-message-author-role="assistant"]');
  await expect(reply).toHaveCount(1, { timeout: 5_000 });
  await page.waitForTimeout(500);
  await expect(reply).toHaveCount(1);
});

test('try-it page: sample → mask all → send → reply restores values on screen only', async ({
  context,
}) => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/welcome.html`);

  await page.getByRole('button', { name: 'Tax help', exact: true }).click();
  const pill = page.getByRole('button', { name: /5 sensitive items/ });
  await expect(pill).toBeVisible();
  await pill.click();
  await page.getByRole('button', { name: 'Mask all' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toContainText('[PAN_1]');

  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const reply = page.locator('[data-demo-reply]');
  await expect(reply.locator('[data-dpg-reveal]')).toHaveCount(5);
  expect(await reply.evaluate((el) => el.textContent)).not.toContain('ABCPE1234F');
});
