import { expect, test, type Page } from '@playwright/test';

// Coastal Drive, the driving game from the waitlist. In the five-tab build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1) it is opened from Community and has an Exit back to the feed.
// The launch build keeps the game page exactly as the kit ships it, with no button in the app.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Builds exists only in the five-tab build, so it tells the two builds apart. */
const isFiveTabBuild = async (page: Page) => (await page.request.get('/builds')).status() !== 404;

test('Coastal Drive is opened from Community and exits back to it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFiveTabBuild(page)), 'The launch build has no button for the game.');

  await page.goto('/?feed=for-you');
  await page.getByRole('link', { name: 'Play Coastal Drive' }).click();
  await expect(page).toHaveURL(/\/play$/);
  const start = page.getByRole('button', { name: 'Start driving' });
  const pause = page.getByRole('button', { name: 'Pause drive' });
  const exit = page.getByRole('link', { name: 'Exit' });
  await expect(start).toBeVisible();
  await expect(exit).toBeVisible();

  // Mid-drive there is no Exit under a thumb: it gives way to Pause, and comes back with the menu.
  await start.click();
  await expect(pause).toBeVisible();
  await expect(exit).toBeHidden();
  await pause.click();
  await expect(exit).toBeVisible();

  await exit.click();
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play Coastal Drive' })).toBeVisible();
});

test('the launch build serves the game as the kit ships it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(await isFiveTabBuild(page), 'Covered above for the five-tab build.');

  await page.goto('/play');
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Exit' })).toHaveCount(0);

  await page.goto('/?feed=for-you');
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play Coastal Drive' })).toHaveCount(0);
});
