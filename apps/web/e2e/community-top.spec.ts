import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Community from Mahdy's design (2026-12-18): Trending and Events at the top with "+" to write, For You
// and Following with the sliders for Builds and Clubs, and Follow on the posts of people you don't
// follow. The launch build keeps its earlier feed.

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

test('a member writes, follows, and finds Events, Builds and Clubs from the top of Community', async ({
  page,
}) => {
  await memberSignIn(page, 'buyer1@carza.test');
  await page.getByRole('button', { name: 'Write a post' }).click();
  await expect(page.getByLabel('New post')).toBeFocused();

  const post = await postToFollow(page);
  await post.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(post.getByRole('button', { name: 'Following' })).toBeVisible();
  // Leave things as they were.
  await post.getByRole('button', { name: 'Following' }).click();
  await expect(post.getByRole('button', { name: 'Follow', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'More in Community' }).click();
  await expect(page.getByRole('menuitem', { name: /Builds/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Clubs/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('main').getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page).toHaveURL(/\/events$/);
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
