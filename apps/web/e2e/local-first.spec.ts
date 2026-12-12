import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { confirmationPath, memberSignIn, PASSWORD, toFeed } from './helpers';

// Local first (Mahdy, 2026-12-12): a member is asked where they drive when they join; the Marketplace's
// cars and the service shops start within 50 miles of them, with Nationwide beside that; and where
// nothing is for sale nearby yet, the whole list is shown with a line saying so.
// The sample dealers, cars and shops are all around Austin, TX, and so is buyer1's home ZIP code.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'Marketplace is switched off in the launch build.');
});

const where = (page: Page) => page.getByRole('navigation', { name: 'Where' });
const firstCar = (page: Page) => page.getByRole('article').first();

test('a member sees the cars and shops near them first, with Nationwide beside it', async ({
  page,
}) => {
  await memberSignIn(page, 'buyer1@carza.test');

  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cars for sale near Austin, TX');
  await expect(where(page).getByRole('link')).toHaveText(['Near Austin, TX', 'Nationwide']);
  await expect(where(page).locator('[aria-current]')).toHaveText('Near Austin, TX');
  // Measured from their place: each car says how far away it is.
  await expect(firstCar(page)).toContainText(/\d mi away/);

  await where(page).getByRole('link', { name: 'Nationwide' }).click();
  await expect(page).toHaveURL(/[?&]nationwide=1/);
  await expect(where(page).locator('[aria-current]')).toHaveText('Nationwide');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cars for sale');
  await expect(firstCar(page)).not.toContainText('mi away');

  // Nationwide stays while the list is sorted, and "near me" is one tap back.
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('price_asc');
  await expect(page).toHaveURL(/nationwide=1.*sort=price_asc/);
  await expect(where(page).locator('[aria-current]')).toHaveText('Nationwide');
  await where(page).getByRole('link', { name: 'Near Austin, TX' }).click();
  await expect(page).not.toHaveURL(/nationwide/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cars for sale near Austin, TX');

  // Service shops: the same place, the same choice.
  await page.goto('/parts/services/detailing');
  await expect(page.getByRole('button', { name: 'Near Austin, TX' })).toBeVisible();
  const distances = page.getByRole('navigation', { name: 'Distance' });
  await expect(distances.getByRole('link')).toHaveText([
    '10 mi',
    '25 mi',
    '50 mi',
    '100 mi',
    'Nationwide',
  ]);
  await expect(distances.locator('[aria-current]')).toHaveText('50 mi');
  await distances.getByRole('link', { name: 'Nationwide' }).click();
  await expect(page).toHaveURL(/[?&]r=all/);
  await expect(distances.locator('[aria-current]')).toHaveText('Nationwide');
});

test('a new member is asked where they drive, and where nothing is for sale nearby they get the whole list', async ({
  page,
  context,
}) => {
  // Accounts and their emails: only ever against the local stack.
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Joining is only tested against the local stack.',
  );
  // The phone is in Salt Lake City, and its owner lets Carza use its location.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 40.7608, longitude: -111.891 });

  const tag = randomUUID().slice(0, 13).replace('-', '_');
  const email = `joiner-${tag}@carza.test`;
  await page.goto('/sign-up');
  await page.getByLabel('Display name').fill('Sam Rivera');
  await page.getByLabel('Username').fill(`sam_${tag}`);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/welcome$/);

  // Setup comes to the question after what they like and the brands they follow.
  const asked = page.getByRole('heading', { name: 'Where do you drive?' });
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await expect(async () => {
    if (await asked.isVisible()) return;
    await skip.click({ timeout: 2_000 });
    await expect(asked).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'You’re in Salt Lake City, UT. Continue to save it.',
  );
  await expect(page.getByLabel('ZIP code')).toHaveValue(/^84\d{3}$/);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(asked).toBeHidden();
  await toFeed(page);

  // No sample car is within 50 miles of Salt Lake City: the whole list, and a line saying so.
  await page.goto('/search');
  await expect(
    page.getByText(
      'Nothing for sale within 50 miles of Salt Lake City, UT yet. Showing cars everywhere.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('article').nth(1)).toBeVisible();
  await expect(where(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cars for sale');
});
