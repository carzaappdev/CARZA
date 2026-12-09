import { expect, test, type Page } from '@playwright/test';

// Coastal Drive, the driving game from the waitlist. In the full-experience build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1) it is the sixth bottom tab, right of Profile, and the game has an
// Exit back to the feed. The launch build has no tab for it and keeps the game page as the kit ships it.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Builds exists only in the full-experience build, so it tells the two builds apart. */
const isFullApp = async (page: Page) => (await page.request.get('/builds')).status() !== 404;

test('Coastal Drive is the last bottom tab, opens the game, and the game exits back to the feed', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(!(await isFullApp(page)), 'The launch build has no tab for the game.');

  await page.goto('/?feed=for-you');
  const bar = page.getByRole('navigation', { name: 'Main' }).last();
  // Six icons, named for screen readers, with the game on the right of Profile.
  await expect(bar.getByRole('link')).toHaveCount(6);
  expect(
    await bar
      .getByRole('link')
      .evaluateAll((links) => links.map((a) => a.getAttribute('aria-label'))),
  ).toEqual(['Community', 'Marketplace', 'News', 'My Garage', 'Profile', 'Coastal Drive']);

  await bar.getByRole('link', { name: 'Coastal Drive' }).click();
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
  await expect(bar.getByRole('link', { name: 'Coastal Drive' })).toBeVisible();
});

test('the launch build has no game tab and serves the game as the kit ships it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.skip(await isFullApp(page), 'Covered above for the full-experience build.');

  await page.goto('/play');
  await expect(page.getByRole('button', { name: 'Start driving' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Exit' })).toHaveCount(0);

  await page.goto('/?feed=for-you');
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Coastal Drive/ })).toHaveCount(0);
});
