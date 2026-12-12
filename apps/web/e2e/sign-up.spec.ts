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

// Supabase answers a sign-up for a taken email in one of two ways. The local stack gives an error
// (the test above). The hosted service gives 200 and a stand-in user with no sign-in methods, which is
// what the live site gets: give the form that answer.
test('the hosted service’s answer for a taken email is read the same way', async ({ page }) => {
  const now = new Date().toISOString();
  await page.route(/\/auth\/v1\/signup(\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: '6f1c2a54-3d0e-4b7a-9c7e-2f6f5f0d8a11',
        aud: 'authenticated',
        role: '',
        email: 'member@carza.test',
        phone: '',
        confirmation_sent_at: now,
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: { display_name: 'Sam Rivera' },
        identities: [],
        created_at: now,
        updated_at: now,
        is_anonymous: false,
      }),
    }),
  );
  await join(page, 'member@carza.test');

  const email = page.getByLabel('Email address');
  await expect(email).toHaveAccessibleDescription(/already has a Carza account/);
  await expect(email).toBeFocused();
  await expect(checkYourEmail(page)).toBeHidden();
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
