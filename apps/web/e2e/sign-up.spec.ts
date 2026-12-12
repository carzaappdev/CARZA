import { expect, test, type Page } from '@playwright/test';
import { PASSWORD } from './helpers';

// Joining with an email and a password. An email that already has an account is told so, on the
// form; a new one is sent a link to confirm.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await page.goto('/sign-up');
});

const checkYourEmail = (page: Page) => page.getByRole('heading', { name: 'Check your email' });

async function join(page: Page, email: string) {
  await page.getByLabel('Display name').fill('Sam Rivera');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('an email that already has an account is told so, with the ways back in', async ({ page }) => {
  await join(page, 'buyer1@carza.test');

  // Said on the email field itself, which takes the focus so it is on screen and read out.
  const email = page.getByLabel('Email address');
  await expect(email).toHaveAccessibleDescription(/already has a Carza account/);
  await expect(email).toBeFocused();
  await expect(email).toHaveValue('buyer1@carza.test');
  const form = page.locator('form');
  await expect(form.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  await expect(form.getByRole('link', { name: 'reset your password' })).toHaveAttribute(
    'href',
    '/reset-password',
  );
  // Nothing was sent, and the screen no longer says something was.
  await expect(checkYourEmail(page)).toBeHidden();

  // A different email goes through from the same form.
  await join(page, `joiner-${Date.now()}@carza.test`);
  await expect(checkYourEmail(page)).toBeVisible();
});

test('a new email is sent a link, and so is one that has not opened its link yet', async ({
  page,
}) => {
  const email = `joiner-${Date.now()}@carza.test`;
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // Joining again before the link is opened: the account is still waiting, so it is the inbox again.
  await page.getByRole('button', { name: 'Wrong email? Start over' }).click();
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});
