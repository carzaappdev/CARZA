import { expect, test, type Page, type Route } from '@playwright/test';
import { LEGAL_IN_FORCE } from '../src/components/legal/legal';
import { join, onlyLocally } from './helpers';

// A member who hasn't agreed to the current version of the Terms is asked to. They can put it off while
// they have notice of it; once it counts for them they agree, or leave.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Nothing is in the way: the account menu opens (so the page's own code has run), and closes again. */
async function expectFreeToBrowse(page: Page) {
  await page.getByTestId('account-link').click();
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('Escape');
}

test('a member from before the current Terms is asked to agree to them', async ({ page }) => {
  test.slow(); // joins first
  // Someone who joined before Carza kept a record: their sign-up says nothing of it.
  await page.route(/\/auth\/v1\/signup(\?|$)/, async (route: Route) => {
    const body = route.request().postDataJSON() as { data: Record<string, unknown> };
    delete body.data.agreed_to;
    await route.continue({ postData: JSON.stringify(body) });
  });
  await join(page);
  const ask = page.getByRole('dialog', { name: 'We’ve updated our Terms' });
  await page.clock.setFixedTime(LEGAL_IN_FORCE - 86_400_000);
  await page.goto('/events');
  await expect(ask).toContainText(/They apply to you from [A-Z][a-z]+ \d+, \d{4}\./);

  // The texts can be read first, and the answer can wait.
  await ask.getByRole('link', { name: 'Privacy Policy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
  await expectFreeToBrowse(page);
  await page.goto('/events');
  await ask.getByRole('button', { name: 'Not now' }).click();
  await expectFreeToBrowse(page);
  await page.reload();
  await expectFreeToBrowse(page);

  // Once they count for the member, the question stays until it is answered. Settings is still open.
  await page.clock.setFixedTime(LEGAL_IN_FORCE);
  await page.goto('/events');
  await expect(ask).toContainText('They apply now');
  await expect(ask.getByRole('button', { name: 'Not now' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await ask.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/account\/settings$/);
  await expectFreeToBrowse(page);

  await page.goto('/events');
  await ask.getByRole('button', { name: 'I agree' }).click();
  await expect(ask).toHaveCount(0);
  await page.reload();
  await expectFreeToBrowse(page);
});
