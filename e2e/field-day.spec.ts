import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';

/**
 * A technician's day, end to end, in demo mode:
 * lose signal, finish a job with photos and a signature, watch the queue,
 * get signal back, upgrade, generate a report, hit an office conflict,
 * and record a failed visit.
 *
 * With CAPTURE=1 it also writes the README screenshots to docs/screenshots.
 */

const photos = join(__dirname, 'fixtures');
const shotsDir = join(__dirname, '..', 'docs', 'screenshots');

const visible = (page: Page, text: string, exact = false) => page.getByText(text, { exact }).locator('visible=true').first();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).locator('visible=true').first();

async function shot(page: Page, name: string) {
  if (!process.env.CAPTURE) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shotsDir, `${name}.png`) });
}

async function toggleNoSignal(page: Page) {
  await button(page, 'Settings').click();
  await expect(visible(page, 'Demo controls')).toBeVisible();
  await page.getByRole('switch', { name: 'Simulate no signal' }).click();
  await page.goBack();
}

async function sign(page: Page) {
  const pad = page.getByLabel('Signature area. Ask the customer to sign with a finger.');
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  const x0 = box.x + 30;
  const y0 = box.y + box.height * 0.65;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i < 140; i++) {
    const t = i / 139;
    await page.mouse.move(x0 + t * 250 + 14 * Math.sin(t * 22), y0 - 26 * Math.sin(t * 11) * (1 - 0.4 * t) - 10 * Math.cos(t * 22));
  }
  await page.mouse.up();
}

test('a full field day, offline and back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await expect(visible(page, '0 of 5 stops done')).toBeVisible();
  await shot(page, 'today');

  // No signal from here on.
  await toggleNoSignal(page);
  await expect(visible(page, "You're offline")).toBeVisible();

  await visible(page, 'Maya Chen').click();
  await expect(visible(page, 'From the office')).toBeVisible();
  await shot(page, 'job-detail');

  await button(page, 'Start driving').click();
  await expect(visible(page, 'Saved on phone, waiting to sync')).toBeVisible();
  await button(page, "I've arrived").click();
  await button(page, 'Complete job').click();

  for (const label of [
    'All items delivered undamaged',
    'Installation tested and working',
    'Work area left clean and safe',
    'Customer shown how everything works',
  ]) {
    await page.getByRole('radio', { name: `${label}: Yes` }).click();
  }
  for (const file of ['charger.jpg', 'conduit.jpg', 'panel.jpg']) {
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Add photo').click();
    await (await chooser).setFiles(join(photos, file));
    await page.waitForTimeout(500);
  }
  await expect(visible(page, '3 of 4')).toBeVisible();
  await page
    .getByLabel('Notes for the office')
    .fill('Mounted on the left wall, 18 in. from the panel. Customer asked about a second charger for the driveway.');
  await shot(page, 'complete-form');

  // Validation stops a completion without a signature.
  await button(page, 'Complete job').click();
  await expect(visible(page, 'Ask the customer to sign')).toBeVisible();
  await sign(page);
  await shot(page, 'signature');

  await button(page, 'Complete job').click();
  await expect(visible(page, 'Proof of completion')).toBeVisible();
  await expect(visible(page, 'Saved on this phone. It sends itself when there is signal.')).toBeVisible();
  await shot(page, 'job-saved-offline');

  await page.goBack();
  await expect(visible(page, '1 of 5 stops done')).toBeVisible();
  await shot(page, 'today-offline');

  // Two status changes, three photos and the completion wait in order.
  await visible(page, 'Offline, 6 saved on phone').click();
  await expect(visible(page, '6 changes saved on this phone')).toBeVisible();
  await shot(page, 'sync-queue-offline');
  await page.goBack();

  // Signal returns and the queue drains by itself.
  await toggleNoSignal(page);
  await visible(page, 'Synced ').click({ timeout: 30_000 });
  await expect(visible(page, 'Everything is synced')).toBeVisible();
  await shot(page, 'sync-done');
  await page.goBack();

  // Pro, then the AI report from the synced record.
  await visible(page, 'Maya Chen').click();
  await expect(visible(page, 'Received by the office.')).toBeVisible();
  await button(page, 'See Pro').click();
  await shot(page, 'paywall');
  await button(page, 'Start free trial').click();
  await button(page, 'Write report').click();
  const message = visible(page, 'Message for the customer', true);
  await expect(message).toBeVisible();
  await message.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 120);
  await shot(page, 'ai-report');
  await page.goBack();

  // The office cancels a job the phone still shows as open.
  await button(page, 'Settings').click();
  await button(page, 'Cancel next job from the office').click();
  await expect(visible(page, 'The office cancelled NL-24822')).toBeVisible();
  await shot(page, 'demo-controls');
  await page.goBack();
  await visible(page, 'Jordan Ellis').click();
  await button(page, 'Start driving').click();
  await expect(visible(page, 'The office cancelled this job.')).toBeVisible();
  await shot(page, 'conflict');
  await button(page, 'Dismiss').click();
  await page.goBack();

  // A visit that cannot be completed.
  await visible(page, 'Priya Natarajan').click();
  await button(page, "Can't complete").click();
  await page.getByRole('radio').filter({ hasText: 'Customer not home' }).click();
  await page.getByLabel('Notes').fill('Buzzed twice and called, no answer. Left a card at the door.');
  await shot(page, 'fail-form');
  await button(page, 'Mark as not completed').click();
  await expect(visible(page, 'Why it was not completed')).toBeVisible();
  await page.goBack();
  await expect(visible(page, '3 of 5 stops done')).toBeVisible();
  await page.waitForTimeout(2500);
  await shot(page, 'today-progress');

  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'today-dark');
  await visible(page, 'Maya Chen').click();
  await expect(visible(page, 'Proof of completion')).toBeVisible();
  await shot(page, 'job-dark');

  expect(errors).toEqual([]);
});
