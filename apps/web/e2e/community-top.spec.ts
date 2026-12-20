import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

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
    .first();
  const href = await first.locator('a[href^="/p/"]').first().getAttribute('href');
  return page.locator('article', { has: page.locator(`a[href="${href}"]`) });
}

test('a member writes, follows, and finds Builds and Clubs from the top of Community', async ({
  page,
}) => {
  await memberSignIn(page, 'buyer1@carza.test');
  await page.getByRole('button', { name: 'Write a post' }).click();
  await expect(page.getByLabel('New post')).toBeFocused();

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
  await page.getByRole('button', { name: 'Write a post' }).click();
  await expect(prompt).toContainText('Join Carza to post.');
  await prompt.getByRole('button', { name: 'Close' }).click();
  await expect(prompt).toHaveCount(0);

  const post = await postToFollow(page);
  await post.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(prompt).toContainText('Join Carza to follow people.');
});

test('a member’s photo post shows in Trending', async ({ page }) => {
  await memberSignIn(page, 'buyer3@carza.test');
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
  await page.getByLabel('New post').fill(`Trending test ${Date.now()}`);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Posted')).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Trending' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Trending: post by Marcus Lee' })).toBeVisible();
});
