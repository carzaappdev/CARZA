import { devices, expect, test } from '@playwright/test';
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
  const path = await postReel(page, caption);

  // Hers is in both feeds: she sees her own in Following.
  const card = page.getByRole('main').getByRole('article').filter({ hasText: caption });
  await page.goto('/?feed=following');
  await expect(card).toBeVisible();
  await page.goto('/');
  const opens = card.getByRole('link', { name: 'Open reel by Dana Whitfield' });
  await expect(opens).toHaveAttribute('href', path);

  // Its cover until it's at the middle of the screen, then the video, muted; and only that one.
  const video = card.locator('video');
  await expect(card.locator('img[src*="/reels/"], img[src*="%2Freels%2F"]')).toHaveCount(1);
  await expect(video).toHaveCount(0);
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted && !v.paused)).toBe(true);
  await expect(page.getByRole('article').locator('video')).toHaveCount(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(video).toHaveCount(0);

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
    const theirs = visitor.getByRole('article').filter({ hasText: caption });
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

  // Her like and the comment are kept, and she can delete it from the feed.
  await page.goto('/');
  await expect(card.locator('button[aria-pressed="true"]')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Comments, 1' })).toBeVisible();
  await card.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByText('Reel deleted')).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
