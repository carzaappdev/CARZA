import { expect, test, type Locator, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Verified badges: a small check on the bottom right of a profile picture, wherever the picture is
// shown. In the seed (supabase/seed.sql) Jordan Reyes (@buyer1) has the blue one, and Marcus Lee
// (@buyer3) and Sam Okafor (@volt_staff) have none. Only a Carza admin gives or removes one.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** The blue badge. Found by its marker: a picture is hidden from screen readers where a name sits next to it. */
const badge = (within: Page | Locator) => within.locator('[data-badge="verified"]');
const adminSwitch = (page: Page) =>
  page.getByRole('button', { name: /^(Verified|Give verified badge)$/ });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Not on screen.');
  return box;
}

/** The badge is blue, and sits on the bottom right of the picture it belongs to. */
async function expectOnBottomRight(mark: Locator) {
  await expect(mark).toBeVisible();
  // Its label, as written: on a post the picture is hidden from screen readers (the name is next to it).
  await expect(mark).toHaveAttribute('aria-label', 'Verified by Carza');
  expect(
    await mark
      .locator('path')
      .first()
      .evaluate((path) => getComputedStyle(path).fill),
  ).toBe('rgb(29, 155, 240)');
  const box = await boxOf(mark);
  const picture = await boxOf(mark.locator('xpath=..'));
  const right = picture.x + picture.width;
  const bottom = picture.y + picture.height;
  // In the bottom right quarter, touching that corner's edges (a profile's picture has a 4px frame).
  expect(box.x).toBeGreaterThan(picture.x + picture.width / 2);
  expect(box.y).toBeGreaterThan(picture.y + picture.height / 2);
  expect(right - (box.x + box.width)).toBeGreaterThanOrEqual(0);
  expect(right - (box.x + box.width)).toBeLessThanOrEqual(5);
  expect(bottom - (box.y + box.height)).toBeGreaterThanOrEqual(0);
  expect(bottom - (box.y + box.height)).toBeLessThanOrEqual(5);
  // Small: well under half the picture.
  expect(box.width).toBeLessThan(picture.width / 2);
}

test('a verified member’s picture carries the badge on posts, their profile and messages', async ({
  page,
}) => {
  await memberSignIn(page, 'buyer3@carza.test');

  // Posts: on the verified member's, not on anyone else's. A post is found by its author's name at
  // the top, which is a link (a post that only mentions someone has their @username instead).
  const postBy = (name: string) =>
    page
      .getByRole('article')
      .filter({ has: page.getByRole('link', { name, exact: true }) })
      .first();
  const theirs = postBy('Jordan Reyes');
  await expectOnBottomRight(badge(theirs));
  const mine = postBy('Marcus Lee');
  await expect(mine).toBeVisible();
  await expect(badge(mine)).toHaveCount(0);

  // Their profile.
  await page.goto('/u/buyer1');
  await expect(page.getByRole('heading', { level: 1, name: 'Jordan Reyes' })).toBeVisible();
  await expectOnBottomRight(badge(page.getByRole('main')).first());
  // A member has nothing to give a badge with, and nothing to ask for one with.
  await expect(adminSwitch(page)).toHaveCount(0);

  // A thread with them: the picture at the top and the one that opens the thread.
  await page.getByRole('button', { name: 'Message' }).click();
  await page.waitForURL(/\/messages\/[0-9a-f-]{36}$/);
  await expectOnBottomRight(badge(page.getByRole('main')).first());
  await expectOnBottomRight(badge(page.getByRole('main')).nth(1));

  // Someone without a badge has none, here on their own profile.
  await page.goto('/u/buyer3');
  await expect(page.getByRole('heading', { level: 1, name: 'Marcus Lee' })).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
});

test('a Carza admin gives a member the badge and takes it back', async ({ page }) => {
  await memberSignIn(page, 'admin@carza.test');
  await page.goto('/u/volt_staff');
  await expect(page.getByRole('heading', { level: 1, name: 'Sam Okafor' })).toBeVisible();
  const main = page.getByRole('main');
  const give = page.getByRole('button', { name: 'Give verified badge' });
  const remove = page.getByRole('button', { name: 'Verified', exact: true });
  page.on('dialog', (dialog) => void dialog.accept());

  // An earlier run that stopped half way may have left the badge on: start without it.
  await expect(give.or(remove)).toBeVisible();
  if (await remove.isVisible()) {
    await remove.click();
    await expect(give).toBeVisible();
  }
  await expect(badge(main)).toHaveCount(0);

  await give.click();
  await expect(page.getByText('Verified badge given')).toBeVisible();
  await expect(remove).toBeVisible();
  await expectOnBottomRight(badge(main).first());
  // It is saved, not only drawn.
  await page.reload();
  await expect(remove).toBeVisible();
  await expectOnBottomRight(badge(main).first());

  await remove.click();
  await expect(page.getByText('Verified badge removed')).toBeVisible();
  await expect(give).toBeVisible();
  await expect(badge(main)).toHaveCount(0);
});
