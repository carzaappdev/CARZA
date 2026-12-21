import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PASSWORD, toFeed } from './helpers';

// "Keep me signed in" on the sign-in pages (Mahdy, 2026-12-21): ticked to start with, which keeps a
// member signed in as before; left unticked, the session ends once the browser has been closed.

/** What closing the browser does to its cookies: the ones without an expiry are gone. */
async function closeBrowser(context: BrowserContext) {
  const lasting = (await context.cookies()).filter((cookie) => cookie.expires !== -1);
  await context.clearCookies();
  await context.addCookies(lasting);
}

async function signIn(page: Page, keep: boolean) {
  await page.goto('/sign-in');
  const box = page.getByLabel('Keep me signed in');
  await expect(box).toBeChecked();
  if (!keep) await box.uncheck();
  await page.getByLabel('Email').fill('buyer2@carza.test');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await toFeed(page);
}

const signedOut = (page: Page) => expect(page.locator('[data-welcome]')).toBeVisible();

test('"Keep me signed in": ticked, a member stays signed in after closing the browser', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await signIn(page, true);
  await closeBrowser(context);
  await page.goto('/');
  await toFeed(page);
});

test('"Keep me signed in": unticked, the session lasts while the browser is open and ends when it closes', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await signIn(page, false);
  await page.goto('/');
  await toFeed(page);

  await closeBrowser(context);
  await page.goto('/');
  await signedOut(page);
  // The session is gone from the device, and so is the choice: the next person starts from the default.
  const left = (await context.cookies()).map((cookie) => cookie.name);
  expect(left.filter((name) => name.startsWith('sb-') || name === 'carza_until_close')).toEqual([]);
  await page.goto('/sign-in');
  await expect(page.getByLabel('Keep me signed in')).toBeChecked();
});

test('"Keep me signed in" is on the business logins too', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The business logins are switched off in the launch build.');
  for (const door of ['/dealer', '/service-shop', '/parts-shop']) {
    await page.goto(`${door}/login`);
    await expect(page.getByLabel('Keep me signed in')).toBeChecked();
  }
});
