import { devices, expect, test, type Locator } from '@playwright/test';
import { memberSignIn, postReel } from './helpers';

// Reels in Community's feed (Mahdy, 2026-12-22: "Reels posted on the app don't show on the community
// feed"): among the posts in For You and Following, laid out as a post is. The launch build has a tab
// for reels and keeps them out of its feed, so this spec skips itself there.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'The launch build keeps its earlier feed.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('a reel is in the feed: it plays there, and is liked, commented on, opened and deleted', async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow(); // an upload, two people, and a video that has to play
  page.on('dialog', (dialog) => void dialog.accept());
  await memberSignIn(page, 'lakeside-owner@carza.test');
  const caption = `Feed reel ${Date.now()}`;
  const older = `Older ${caption}`;
  await postReel(page, older);
  const path = await postReel(page, caption);

  // Hers is in both feeds: she sees her own in Following.
  const reels = page.getByRole('main').getByRole('article').filter({ hasText: caption });
  const under = reels.filter({ hasText: older });
  const card = reels.filter({ hasNotText: older });
  await page.goto('/?feed=following');
  await expect(card).toBeVisible();
  await page.goto('/');
  const opens = card.getByRole('link', { name: 'Open reel by Dana Whitfield' });
  await expect(opens).toHaveAttribute('href', path);

  // In sight but not at the middle of the screen, it's its cover. At the middle the video plays, muted,
  // and only that one, though the reel under it is in sight too.
  const video = card.locator('video');
  const playing = page.getByRole('article').locator('video');
  const cover = (reel: Locator) => reel.locator('img[src*="reels"]');
  /** Scrolls until the card starts this far down the screen: 0 is the top, 1 the bottom. */
  const startAt = (share: number) =>
    card.evaluate(
      (el, share) => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight * share),
      share,
    );
  await startAt(0.6);
  await expect(cover(card)).toBeInViewport();
  await page.waitForTimeout(600); // longer than a reel waits before it plays
  await expect(playing).toHaveCount(0);
  await startAt(-0.1);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted && !v.paused)).toBe(true);
  await expect(cover(under)).toBeInViewport();
  await expect(playing).toHaveCount(1);
  await startAt(0.6);
  await expect(playing).toHaveCount(0);

  await card.getByRole('button', { name: /^Like\b/ }).click();
  await expect(card.locator('button[aria-pressed="true"]')).toBeVisible();
  await card.getByRole('button', { name: 'Comments, 0' }).click();
  const comments = page.getByRole('dialog', { name: 'Comments' });
  await comments.getByPlaceholder('Add a comment…').fill('First!');
  await comments.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(comments.getByRole('article').filter({ hasText: 'First!' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Comments, 1' })).toBeVisible();

  // Someone with no account sees it too, and is asked to join for anything but watching.
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  try {
    const visitor = await context.newPage();
    await visitor.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await visitor.goto('/?feed=for-you');
    const theirs = visitor
      .getByRole('article')
      .filter({ hasText: caption })
      .filter({ hasNotText: older });
    const prompt = visitor.getByRole('dialog', { name: 'You need a Carza account' });
    for (const [button, words] of [
      [/^Like, 1 like$/, 'Join Carza to like reels.'],
      ['Comments, 1', 'Join Carza to comment.'],
      ['Share', 'Join Carza to share reels.'],
    ] as const) {
      await theirs.getByRole('button', { name: button }).click();
      await expect(prompt).toContainText(words);
      await prompt.getByRole('button', { name: 'Close' }).click();
      await expect(prompt).toHaveCount(0);
    }
    await theirs.getByRole('link', { name: 'Open reel by Dana Whitfield' }).click();
    await expect(visitor).toHaveURL(path);
  } finally {
    await context.close();
  }

  // Her like and the comment are kept, and she can delete her reels from the feed.
  await page.goto('/');
  await expect(card.locator('button[aria-pressed="true"]')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Comments, 1' })).toBeVisible();
  for (const reel of [card, under]) {
    await reel.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(reel).toHaveCount(0);
  }
  await expect(page.getByText('Reel deleted').first()).toBeVisible();
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
