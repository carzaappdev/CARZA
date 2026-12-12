import { expect, test, type Page } from '@playwright/test';

// Marketplace → Cars has a search box: type a car and the list narrows to it, as you type.
// The sample cars include a Land Rover Range Rover and several Chevrolet Silverado 1500s.

const titles = (page: Page) => page.getByRole('article').getByRole('heading');

/** Waits for the list to hold only cars with `name` in their title, and at least one. */
async function expectOnly(page: Page, name: RegExp) {
  await expect(async () => {
    const shown = await titles(page).allInnerTexts();
    expect(shown.length).toBeGreaterThan(0);
    for (const title of shown) expect(title).toMatch(name);
  }).toPass();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'Marketplace is switched off in the launch build.');
  await page.goto('/search');
});

test('typing “Range Rover” shows the Range Rovers at once, without leaving the box', async ({
  page,
}) => {
  const box = page.getByRole('searchbox', { name: 'Search cars by make or model' });
  await expect(titles(page).nth(1)).toBeVisible();
  const everything = await titles(page).count();

  await box.click();
  await box.pressSequentially('Range Rover', { delay: 60 });
  await expectOnly(page, /Range Rover/);
  await expect(page).toHaveURL(/[?&]q=Range(%20|\+)Rover/);
  // The list changed under the box; the box itself was left alone.
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Range Rover');
  await expect(page.getByText(/^\d+ match(es)? ·/)).toBeVisible();

  // A car nobody is selling says so, by name.
  await box.pressSequentially(' zzzz', { delay: 30 });
  await expect(
    page.getByRole('heading', { name: 'No cars match “Range Rover zzzz”' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(box).toHaveValue('');
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(titles(page)).toHaveCount(everything);
});

test('a model’s family name finds it, and the search stays when the list is sorted or filtered', async ({
  page,
}) => {
  const box = page.getByRole('searchbox', { name: 'Search cars by make or model' });
  // "Silverado" is the start of "Silverado 1500", the way "Range Rover" is of "Range Rover Sport".
  await box.fill('chevy silverado');
  await box.press('Enter');
  await expectOnly(page, /Chevrolet Silverado 1500/);
  const found = await titles(page).count();

  await page.getByRole('combobox', { name: /sort/i }).selectOption('price_asc');
  await expect(page).toHaveURL(/q=chevy(%20|\+)silverado.*sort=price_asc/);
  await expectOnly(page, /Chevrolet Silverado 1500/);
  await expect(titles(page)).toHaveCount(found);
  await expect(box).toHaveValue('chevy silverado');

  // A link to a search opens with the box filled in, and narrows with the other filters.
  await page.goto('/search?q=silverado&yearMin=2020');
  await expect(box).toHaveValue('silverado');
  await expectOnly(page, /^202\d Chevrolet Silverado 1500/);
  expect(await titles(page).count()).toBeLessThan(found);
});
