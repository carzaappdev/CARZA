import { expect, test, type Page } from '@playwright/test';
import { businessLogIn, join, memberSignIn, onlyLocally, toFeed } from './helpers';

// A page can still be open when its session is over: the member signed out in another tab or on another
// device, or the 24 hours of an unticked "Keep me signed in" are up. The next button says to sign in, and
// Sign out still works.

/** The session ends behind the open page. */
const endSession = (page: Page) => page.context().clearCookies();

/** The button's own answer, not the page that says something went wrong. */
async function asksToSignIn(page: Page, words: string) {
  const broken = page.getByRole('heading', { name: 'Something went wrong' });
  await expect(page.getByText(words, { exact: true }).or(broken)).toBeVisible();
  await expect(broken).toBeHidden();
}

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
});

test('in Settings, a switch says to sign in, and Sign out signs out', async ({ page }) => {
  onlyLocally();
  await join(page);
  await toFeed(page);
  await page.goto('/account/settings');
  const likes = page.getByRole('switch', { name: 'Likes' });
  await expect(likes).toBeChecked();

  await endSession(page);
  await likes.click();
  await asksToSignIn(page, 'Sign in first.');
  await expect(likes).toBeChecked();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();

  // Opening the page again asks for it too, with the way back.
  await page.goto('/account/settings');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Fsettings$/);
});

test('a message or a car says so too, and keeps what was typed', async ({ page }) => {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');
  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/messages');
  await page.locator('a[href^="/messages/"]').first().click();
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('Can I see it on Saturday?');
  await endSession(page);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await asksToSignIn(page, 'Sign in to send messages.');
  await expect(box).toHaveValue('Can I see it on Saturday?');

  await businessLogIn(page, '/dealer', 'lakeside-staff@carza.test');
  await page.getByRole('link', { name: '+ Add Vehicle' }).click();
  await page.getByLabel('Year').fill('2022');
  await page.getByLabel('Make').selectOption({ label: 'Ferrari' });
  await page.getByLabel('Model').selectOption({ label: 'Roma' });
  await page.getByLabel('Stock number').fill('OVER1');
  await page.getByLabel('Mileage').fill('2,482');
  await page.getByLabel('Asking price (USD)').fill('459,950');
  await endSession(page);
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await asksToSignIn(page, 'Log in first.');
  await expect(page.getByLabel('Stock number')).toHaveValue('OVER1');
});
