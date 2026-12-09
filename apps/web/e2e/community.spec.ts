import { expect, test } from '@playwright/test';

// The Community sections of the five-tab development build (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1).
// The launch build hides Builds, so this spec skips itself there.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('Builds is reached from Community and leads back to it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const builds = await page.request.get('/builds');
  test.skip(builds.status() === 404, 'Builds is switched off in the launch build.');

  await page.goto('/?feed=for-you');
  await page
    .getByRole('main')
    .getByRole('link', { name: /Builds/ })
    .click();
  await expect(page).toHaveURL(/\/builds$/);
  await expect(page.getByRole('heading', { name: 'Builds', level: 1 })).toBeVisible();

  // Builds has no tab of its own: it names where it belongs and goes back there, to the feed itself
  // (for a visitor who isn't signed in, "/" alone would be the welcome screen).
  const back = page.getByRole('main').getByRole('link', { name: 'Community' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /Builds/ })).toBeVisible();
});
