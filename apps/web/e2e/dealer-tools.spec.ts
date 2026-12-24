import { expect, test } from '@playwright/test';
import { businessLogIn } from './helpers';

// What isn't about one tool: the history of what happened at a business, and what Carza lays over its
// screens. Part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides the dealer
// area, so this spec skips itself there.
const OWNER = 'lakeside-owner@carza.test';

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer access is switched off in the launch build.');
  await businessLogIn(page, '/dealer', OWNER);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
});

test('Listing Activity goes back past its newest hundred entries', async ({ page }) => {
  await page.goto(`${new URL(page.url()).pathname}/activity`);
  const entries = page.getByRole('main').getByRole('listitem');
  await expect(entries).toHaveCount(100);
  const newest = await entries.first().innerText();

  await page.getByRole('link', { name: 'Show older activity' }).click();
  await expect(page).toHaveURL(/\/activity\?before=\d+$/);
  await expect(entries.first()).toBeVisible();
  expect(await entries.first().innerText()).not.toBe(newest);
});

test('the cookie notice stays off a conversation’s message box', async ({ page }) => {
  const notice = page.getByRole('region', { name: 'Cookie notice' });
  await expect(notice).toBeVisible();

  await page.goto(`${new URL(page.url()).pathname}/leads`);
  await page.getByRole('main').locator('a[href*="/leads/"]').first().click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  await expect(notice).toBeHidden();

  // It waits for the next screen: nobody has read it yet. The feed's post box is no message box.
  await page.goBack();
  await expect(notice).toBeVisible();
  await page.goto('/?feed=for-you');
  await expect(page.locator('form[data-composer]').first()).toBeVisible();
  await expect(notice).toBeVisible();
});
