import { expect, test } from '@playwright/test';
import { memberSignIn } from './helpers';

// The Community sections of the full-experience development build (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1).
// The launch build hides Builds, so this spec skips itself there.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('Builds is reached from Community and leads back to it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const builds = await page.request.get('/builds');
  test.skip(builds.status() === 404, 'Builds is switched off in the launch build.');

  // Builds opens from the sliders at the end of For You and Following (2026-12-18).
  await page.goto('/?feed=for-you');
  await page.getByRole('button', { name: 'More in Community' }).click();
  await page.getByRole('menuitem', { name: /Builds/ }).click();
  await expect(page).toHaveURL(/\/builds$/);
  await expect(page.getByRole('heading', { name: 'Builds', level: 1 })).toBeVisible();

  // Builds has no tab of its own: it names where it belongs and goes back there, to the feed itself
  // (for a visitor who isn't signed in, "/" alone would be the welcome screen).
  const back = page.getByRole('main').getByRole('link', { name: 'Community' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More in Community' })).toBeVisible();
});

test('a feed tab lights up the moment it is tapped, before its posts arrive', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await memberSignIn(page, 'buyer1@carza.test');
  const feeds = page.getByRole('navigation', { name: 'Feeds' });
  const forYou = feeds.getByRole('link', { name: 'For you' });
  const following = feeds.getByRole('link', { name: 'Following' });
  await expect(forYou).toHaveAttribute('data-selected');
  await expect(following).not.toHaveAttribute('data-selected');

  // Switching feeds reloads the screen you are on, so there is no loading screen to show. Hold the
  // answer back, as a slow connection would: the tab itself has to show the tap was taken.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.searchParams.get('feed') === 'following',
    async (route) => {
      await held;
      await route.continue();
    },
  );

  await following.click();
  await expect(following).toHaveAttribute('data-selected');
  await expect(forYou).not.toHaveAttribute('data-selected');
  // What a screen reader is told still follows the posts on screen, not the tap.
  await expect(forYou).toHaveAttribute('aria-current', 'page');

  release();
  await expect(following).toHaveAttribute('aria-current', 'page');
  await expect(following).toHaveAttribute('data-selected');
  await expect(forYou).not.toHaveAttribute('data-selected');
});
