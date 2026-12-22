import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { isUnder, memberSignIn, postReel } from './helpers';

// Community from Mahdy's design (2026-12-18): Trending at the top with "+" to write, For You and
// Following with the sliders for Builds and Clubs, and Follow on the posts of people you don't follow.
// Events left the top for a tab of its own on 2026-12-20. The launch build keeps its earlier feed, so
// this spec skips itself there.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'The launch build keeps its earlier feed.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** A post in the feed by someone the viewer doesn't follow, found again by its own link. */
async function postToFollow(page: Page) {
  const first = page
    .getByRole('main')
    .locator('article', { has: page.getByRole('button', { name: 'Follow', exact: true }) })
    .filter({ has: page.getByRole('link', { name: /^Open post by/ }) })
    .first();
  const href = await first.locator('a[href^="/p/"]').first().getAttribute('href');
  return page.locator('article', { has: page.locator(`a[href="${href}"]`) });
}

test('a member writes, follows, and finds Builds and Clubs from the top of Community', async ({
  page,
}) => {
  await memberSignIn(page, 'buyer1@carza.test');
  // The "+" asks which (Mahdy, 2026-12-22): a post goes to the post box, a reel to its own page.
  const plus = page.getByRole('button', { name: 'Create', exact: true });
  await plus.tap();
  // The post box takes focus inside the tap itself and never loses it: an iPhone opens its keyboard
  // only for a box focused by the tap, and puts it away when the box loses focus.
  await page.evaluate(() => {
    const { dataset } = document.body;
    window.addEventListener(
      'click',
      () => (dataset.focusedInTap = document.activeElement?.tagName),
      {
        once: true,
      },
    );
    const box = document.querySelector('[data-composer] textarea');
    box?.addEventListener('blur', () => (dataset.lostFocus = 'yes'));
  });
  await page.getByRole('menuitem', { name: 'Write a post' }).tap();
  await expect(page.locator('body')).toHaveAttribute('data-focused-in-tap', 'TEXTAREA');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByLabel('New post')).toBeFocused();
  expect(await page.evaluate(() => document.body.dataset.lostFocus)).toBeUndefined();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Post a reel' }).click();
  await expect(page.getByRole('heading', { name: 'Post a reel' })).toBeVisible();
  await expect(page).toHaveURL(/\/reels\/new$/);
  await page.goto('/');

  const post = await postToFollow(page);
  const profile = await post.locator('a[href^="/u/"]').first().getAttribute('href');
  const followed = page.waitForResponse((r) => r.request().method() === 'POST');
  await post.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(post.getByRole('button', { name: 'Following' })).toBeVisible();
  await followed;
  // It stays, to undo, rather than vanishing as the page refreshes.
  await expect(post.getByRole('button', { name: 'Following' })).toBeVisible();
  // Leave things as they were: unfollow from their profile.
  await page.goto(profile ?? '/');
  await page.getByRole('main').getByRole('button', { name: 'Following' }).first().click();
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Follow', exact: true }).first(),
  ).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'More in Community' }).click();
  await expect(page.getByRole('menuitem', { name: /Builds/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Clubs/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');
  // Events is a tab now, not a pill here (2026-12-20).
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Events', exact: true }),
  ).toHaveCount(0);
});

test('a visitor is asked to join to write a post or follow someone', async ({ page }) => {
  await page.goto('/?feed=for-you');
  const prompt = page.getByRole('dialog', { name: 'You need a Carza account' });
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(prompt).toContainText('Join Carza to post.');
  await prompt.getByRole('button', { name: 'Close' }).click();
  await expect(prompt).toHaveCount(0);

  const post = await postToFollow(page);
  await post.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(prompt).toContainText('Join Carza to follow people.');
});

// Trending (Mahdy, 2026-12-21): the top 20 posts and videos by likes, the last 7 days' first and older
// ones after them where the week can't fill the row, text-only posts too, each liked at least once by
// someone other than its author, any number from one person. The sample posts are all words; these
// members have none, so theirs show once someone else likes them.

/** Another member likes what's on `path` (a post's or a reel's own page), and it stays liked. */
async function likeAs(browser: Browser, baseURL: string | undefined, email: string, path: string) {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await memberSignIn(page, email);
    await page.goto(path);
    await page
      .getByRole('button', { name: /^Like\b/ })
      .first()
      .click();
    const liked = page.locator('button[aria-pressed="true"]').first();
    await expect(liked).toBeVisible();
    await page.reload();
    await expect(liked).toBeVisible();
  } finally {
    await context.close();
  }
}

test('a member’s photo post shows in Trending with its photo, once someone else likes it', async ({
  page,
  browser,
  baseURL,
}) => {
  await memberSignIn(page, 'volt-staff@carza.test');
  const photo = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#d4581c';
      ctx.fillRect(0, 0, 800, 1000);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      let binary = '';
      for (const byte of new Uint8Array(await blob.arrayBuffer()))
        binary += String.fromCharCode(byte);
      return btoa(binary);
    }),
    'base64',
  );
  const stored = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes('/storage/v1/object/upload/sign/post-photos/'),
  );
  await page
    .locator('input[type=file][accept*="image/jpeg"]')
    .first()
    .setInputFiles({ name: 'orange.png', mimeType: 'image/png', buffer: photo });
  expect((await stored).status()).toBe(200);
  const body = `Trending test ${Date.now()}`;
  await page.getByLabel('New post').fill(body);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Posted')).toBeVisible();
  const mine = page.getByRole('article').filter({ hasText: body });
  const href = await mine.locator('a[href^="/p/"]').first().getAttribute('href');
  if (!href) throw new Error('The new post has no link.');
  const card = page
    .getByRole('region', { name: 'Trending' })
    .getByRole('link', { name: `Trending: post by Sam Okafor: ${body}` });

  // His own like shows on the post, and doesn't put it in the row.
  await mine.getByRole('button', { name: /^Like\b/ }).click();
  await expect(mine.locator('button[aria-pressed="true"]')).toBeVisible();
  await page.goto('/');
  await expect(mine.locator('button[aria-pressed="true"]')).toBeVisible();
  await expect(card).toHaveCount(0);

  await likeAs(browser, baseURL, 'buyer2@carza.test', href);
  await page.goto('/');
  await expect(card.locator('img')).toBeVisible();
});

test('Trending carries the most liked posts, a post of words as its words', async ({ page }) => {
  await page.goto('/?feed=for-you');
  const trending = page.getByRole('region', { name: 'Trending' });
  // The most liked sample post, three likes: Jordan's, words only.
  await expect(
    trending.getByRole('link', { name: 'Trending: post by Jordan Reyes: Cars and coffee' }),
  ).toContainText('Cars and coffee this Saturday at 8');
  const cards = await trending.getByRole('listitem').count();
  expect(cards).toBeGreaterThan(1);
  expect(cards).toBeLessThanOrEqual(20);
});

test('a member’s video shows in Trending, and plays when it’s the card in the middle', async ({
  page,
  browser,
  baseURL,
}) => {
  await memberSignIn(page, 'metro-staff@carza.test');
  const caption = `Trending video ${Date.now()}`;
  const path = await postReel(page, caption);
  await likeAs(browser, baseURL, 'buyer2@carza.test', path);

  // Swiped to before the page's JavaScript has loaded (held back here, as on a slow phone): once it
  // has, the row is read where it stands.
  let loaded!: () => void;
  const scripts = new Promise<void>((resolve) => (loaded = resolve));
  await page.route(/\/_next\/static\/.+\.js(\?|$)/, async (route) => {
    await scripts;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  const card = page
    .getByRole('region', { name: 'Trending' })
    .getByRole('link', { name: `Trending: video by Ashley Kim: ${caption}` });
  await expect(card).toHaveAttribute('href', /^\/reels\/[0-9a-f-]{36}$/);
  // Only the card in the middle has a video at all: until it gets there, its cover.
  const video = card.locator('video');
  await card.scrollIntoViewIfNeeded();
  loaded();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted && !v.paused)).toBe(true);
  await expect(page.getByRole('region', { name: 'Trending' }).locator('video')).toHaveCount(1);
  // Scrolled away down the feed, it's gone.
  await page.mouse.wheel(0, 2_000);
  await expect(video).toHaveCount(0);

  // Her profile's main page has it too, under My Garage (Mahdy, 2026-12-22). Behind Posts, the Reels
  // tab keeps "Post a reel" beside the reels she has, for the next one.
  await page.goto('/u/metro_staff');
  const garage = page.getByRole('heading', { name: 'My Garage' });
  const mine = page.getByRole('link', { name: `${caption}, ` });
  await expect(mine).toHaveAttribute('href', path);
  expect(await isUnder(mine, garage)).toBe(true);
  await page.goto('/u/metro_staff?tab=reels');
  await expect(page.getByRole('main').getByRole('link', { name: 'Post a reel' })).toBeVisible();
});
