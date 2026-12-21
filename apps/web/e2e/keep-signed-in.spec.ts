import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PASSWORD, toFeed } from './helpers';

// "Keep me signed in" on the sign-in pages (Mahdy, 2026-12-21): ticked to start with, which keeps a
// member signed in as before; left unticked, the session ends once the browser has been closed, or
// 24 hours after signing in.

/** Keeps only the cookies that pass `keep`: what closing the browser, or signing out elsewhere, leaves. */
async function keepCookies(
  context: BrowserContext,
  keep: (c: { name: string; expires: number }) => boolean,
) {
  const left = (await context.cookies()).filter(keep);
  await context.clearCookies();
  await context.addCookies(left);
}

/** Closing the browser: the cookies without an expiry are gone. */
const closeBrowser = (context: BrowserContext) =>
  keepCookies(context, (cookie) => cookie.expires !== -1);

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

const choiceCookie = async (context: BrowserContext) =>
  (await context.cookies()).find((cookie) => cookie.name === 'carza_until_close');

const signedOut = (page: Page) => expect(page.locator('[data-welcome]')).toBeVisible();

test('"Keep me signed in": ticked, a member stays signed in after closing the browser', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await signIn(page, true);
  expect(await choiceCookie(context)).toBeUndefined();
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
  // The server keeps the choice, tied to this session and its 24 hours, where page scripts can't
  // reach it (and Safari can't cut it short).
  const choice = await choiceCookie(context);
  expect(choice?.httpOnly).toBe(true);
  const until = Number(choice?.value.split('.')[1]);
  expect(Math.abs(until - (Date.now() / 1000 + 24 * 60 * 60))).toBeLessThan(10 * 60);

  await page.goto('/');
  await toFeed(page);
  // Alerts stay off: they would go on reaching the device after the session ends.
  await page.goto('/account/settings');
  await expect(page.getByText(/Alerts stay off when you sign in without/)).toBeVisible();

  await closeBrowser(context);
  await page.goto('/');
  await signedOut(page);
  // The session is gone from the device, and so is the choice: the next person starts from the default.
  const left = (await context.cookies()).map((cookie) => cookie.name);
  expect(left.filter((name) => name.startsWith('sb-') || name.startsWith('carza_keep'))).toEqual(
    [],
  );
  expect(left).not.toContain('carza_until_close');
  await page.goto('/sign-in');
  await expect(page.getByLabel('Keep me signed in')).toBeChecked();
});

test('"Keep me signed in": unticked, the session ends after 24 hours even with the browser open', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await signIn(page, false);
  const choice = await choiceCookie(context);
  if (!choice) throw new Error('No choice was kept.');
  // A day later: the deadline has passed.
  const [session] = choice.value.split('.');
  await context.addCookies([
    { ...choice, value: `${session}.${Math.floor(Date.now() / 1000) - 1}` },
  ]);
  await page.goto('/');
  await signedOut(page);
});

test('"Keep me signed in": a choice left from an ended session never signs out the next one', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await signIn(page, false);
  // That session ends elsewhere (signed out on another device): its choice stays on this one.
  await keepCookies(context, (cookie) => !cookie.name.startsWith('sb-'));
  expect(await choiceCookie(context)).toBeDefined();
  await signIn(page, true);
  expect(await choiceCookie(context)).toBeUndefined();
  await closeBrowser(context);
  await page.goto('/');
  await toFeed(page);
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
