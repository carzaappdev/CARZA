import { expect, test, type Page } from '@playwright/test';

// Marketplace → Cars has a search box: type a car and the list narrows to it, as you type.
// Of the sample cars, only CARZA Demo Motors' are the same on every run, a 2024 Land Rover Range Rover
// and a 2024 Porsche 911 (a coupe) among them. The others are drawn at random from other models.

const searchBox = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search cars by make or model' });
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
  await expect(titles(page).nth(1)).toBeVisible();
});

test('typing “Range Rover” shows the Range Rovers at once, without leaving the box', async ({
  page,
}) => {
  const box = searchBox(page);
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

test('the search stays when the list is sorted or filtered', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  const box = searchBox(page);
  await box.fill('porsche 911');
  await box.press('Enter');
  await expectOnly(page, /Porsche 911/);

  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('price_asc');
  await expect(page).toHaveURL(/q=porsche(%20|\+)911.*sort=price_asc/);
  await expectOnly(page, /Porsche 911/);
  await expect(box).toHaveValue('porsche 911');

  // The filters are a form of their own, in a sheet on a phone.
  if (phone) await page.getByRole('button', { name: /^Filters/ }).click();
  const filters = page.getByRole('search', { name: 'Filter cars' });
  await filters.getByText('Coupe', { exact: true }).click();
  if (phone) await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/q=porsche(%20|\+)911.*body=coupe/);
  await expectOnly(page, /Porsche 911/);
  await expect(box).toHaveValue('porsche 911');

  // A link to a search opens with the box filled in, and the other filters narrow it.
  await page.goto('/search?q=range+rover&yearMin=2025');
  await expect(searchBox(page)).toHaveValue('range rover');
  await expect(page.getByRole('heading', { name: 'No cars match these filters' })).toBeVisible();
  await page.goto('/search?q=range+rover&yearMin=2024');
  await expectOnly(page, /^2024 Land Rover Range Rover/);
});

test('a filter chosen right after typing keeps the search', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  // A slow connection: a new list takes longer to come back than it takes to reach a filter.
  await page.route(
    (url) => url.pathname === '/search' && url.searchParams.has('_rsc'),
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    },
  );
  const box = searchBox(page);
  await box.click();
  await box.pressSequentially('porsche 911', { delay: 20 });
  // No Enter and no pause: straight on to a filter, before the search has come back.
  if (phone) await page.getByRole('button', { name: /^Filters/ }).click();
  const filters = page.getByRole('search', { name: 'Filter cars' });
  await filters.getByText('Coupe', { exact: true }).click();
  if (phone) await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/body=coupe/, { timeout: 10_000 });
  await expect(page).toHaveURL(/q=porsche(%20|\+)911/, { timeout: 10_000 });
  await expectOnly(page, /Porsche 911/);
  await expect(box).toHaveValue('porsche 911');
});

test('a tap on a car right after typing opens the car', async ({ page }) => {
  // A slow connection: a car's page takes longer to arrive than the box waits before it searches.
  // (Set before the list loads, so the list can't fetch the cars' pages ahead of the tap either.)
  await page.route(/\/listings\/[^/?]+(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  // The test holds the page's clock, so "right after" doesn't depend on how fast the test runs.
  await page.clock.install();
  await page.goto('/search');
  await expect(titles(page).nth(1)).toBeVisible();
  const box = searchBox(page);
  await box.click();
  await page.clock.pauseAt(Date.now() + 60_000);
  await box.pressSequentially('ran');
  await titles(page).first().getByRole('link').click();
  // The box's pause runs out while the car's page is still on its way...
  await page.clock.runFor(1000);
  await page.clock.resume();
  // ...and the search that was waiting doesn't take the tap's place.
  await expect(page).toHaveURL(/\/listings\//, { timeout: 10_000 });
  await expect(searchBox(page)).toHaveCount(0);
});
