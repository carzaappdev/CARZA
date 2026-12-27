import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Safari on an iPhone or iPad zooms the page in when someone taps a field whose letters are smaller than
// 16px, and leaves it that way (Mahdy's yes to the fix, 2026-12-26).
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'Only phones and tablets zoom in.');
});

async function noSmallFields(page: Page, where: string) {
  const fields = page.locator('input:visible, textarea:visible, select:visible');
  await expect(fields.first(), where).toBeVisible();
  const small = await fields.evaluateAll((all) =>
    all
      .map((field) => [field.getAttribute('name') ?? field.id, getComputedStyle(field).fontSize])
      .filter(([, size]) => parseFloat(size ?? '') < 16),
  );
  expect(small, where).toEqual([]);
}

test('tapping a field a member writes in doesn’t zoom the page in', async ({ page }) => {
  await memberSignIn(page, 'buyer1@carza.test');
  await noSmallFields(page, 'the feed');
  for (const path of ['/events/new', '/account/settings', '/account/garage/new', '/reels/new']) {
    await page.goto(path);
    await noSmallFields(page, path);
  }
});

test('nor do the filters and the payment calculator on cars for sale', async ({ page }) => {
  const front = await page.goto('/search');
  test.skip(front?.status() === 404, 'The Marketplace is switched off in the launch build.');
  await page.getByRole('button', { name: 'Filters' }).click();
  await noSmallFields(page, 'the filters');
  await page.goto('/search');
  await noSmallFields(page, 'the list of cars');
  await page.locator('a[href^="/listings/"]').first().click();
  await expect(page).toHaveURL(/\/listings\//);
  await noSmallFields(page, 'a car');
});
