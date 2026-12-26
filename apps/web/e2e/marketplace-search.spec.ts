import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Marketplace → Cars: the search box opens the search screen (the owner's approved design,
// 2026-12-16). Of the sample cars, only CARZA Demo Motors' are the same on every run, a 2024 Land
// Rover Range Rover and a 2024 Porsche 911 (a coupe) among them. The others are drawn at random.

const box = (page: Page) => page.getByRole('button', { name: /^Search cars/ });
const screen = (page: Page) => page.getByRole('region', { name: 'Search cars' });
const field = (page: Page) => page.getByRole('searchbox', { name: 'Describe the car you’d like' });
const matches = (page: Page) => page.getByRole('region', { name: 'Matching cars' });
const titles = (page: Page) => page.getByRole('article').getByRole('heading');
const ESTIMATE_TERMS = /^Monthly estimates assume 10% down and 60 months at /;

/** Waits for every car shown to have `name` in its title, and at least one. */
async function expectOnly(page: Page, name: RegExp) {
  await expect(async () => {
    const shown = await titles(page).allInnerTexts();
    expect(shown.length).toBeGreaterThan(0);
    for (const title of shown) expect(title).toMatch(name);
  }).toPass();
}

async function openSearch(page: Page) {
  await box(page).click();
  await expect(screen(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'Marketplace is switched off in the launch build.');
});

test('the box opens the screen; Escape, Back and the logo put the list back as it was', async ({
  page,
}, testInfo) => {
  await page.goto('/search?seller=dealer&sort=price_asc');
  await expect(titles(page).nth(1)).toBeVisible();
  // Down the list a little, opened without the test scrolling the box into view first.
  await page.evaluate(() => window.scrollTo(0, 120));
  const top = await page.evaluate(() => window.scrollY);
  const url = page.url();

  await box(page).dispatchEvent('click');
  await expect(screen(page)).toBeVisible();
  // One header: the screen's own. The app's header steps aside; the bottom tabs stay.
  await expect(page.getByRole('link', { name: 'Search people and tags' })).toBeHidden();
  await expect(titles(page)).toHaveCount(0);
  if (testInfo.project.name === 'phone') {
    await expect(page.getByRole('navigation', { name: 'Main' }).last()).toBeVisible();
  }
  for (const name of ['Popular makes', 'Body styles']) {
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  // A fresh account, or a visitor, starts with no history.
  await expect(page.getByRole('heading', { name: 'Recent searches' })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(url);
  await expect(box(page)).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(top);
  await expect(page.getByRole('link', { name: 'Search people and tags' })).toBeVisible();

  // The browser's Back takes the screen away, not the page.
  await openSearch(page);
  await page.goBack();
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(url);
  await openSearch(page);
  await page.getByRole('button', { name: 'Back to Marketplace' }).click();
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(url);

  // From the keyboard, the box takes the focus at once.
  await box(page).focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeFocused();

  // Back with the filters open takes the filters off first.
  await openSearch(page);
  await page.getByRole('button', { name: /^Filters/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(screen(page)).toBeVisible();
  await page.goBack();
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(url);

  // The Marketplace tab goes to the list, whatever is open over it.
  if (testInfo.project.name === 'phone') {
    await openSearch(page);
    await page
      .getByRole('navigation', { name: 'Main' })
      .last()
      .getByRole('link', { name: 'Marketplace' })
      .click();
    await expect(screen(page)).toBeHidden();
    await expect(page).toHaveURL(/\/search$/);
  }

  // Light and dark follow Carza's own setting.
  await openSearch(page);
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(screen(page)).toHaveAttribute('data-cz-theme', 'dark');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Light mode' }).click();
  await expect(screen(page)).toHaveAttribute('data-cz-theme', 'light');
});

test('typing shows the matching cars at once; Search shows them on the Cars list', async ({
  page,
}) => {
  await page.goto('/search');
  await openSearch(page);
  await field(page).fill('Range Rover');
  await expect(matches(page).getByText(/^\d+ cars?$/)).toBeVisible();
  await expectOnly(page, /Range Rover/);
  // What the cars' monthly estimates assume is said wherever they are shown.
  await expect(matches(page).getByText(ESTIMATE_TERMS)).toBeVisible();
  // The list itself hasn't moved yet: typing asks, it doesn't navigate.
  await expect(page).not.toHaveURL(/[?&]q=/);

  await field(page).fill('Range Rover zzzz');
  await expect(
    page.getByRole('heading', { name: 'No cars match “Range Rover zzzz”' }),
  ).toBeVisible();

  await field(page).fill('Range Rover');
  await field(page).press('Enter');
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(/[?&]q=Range(%20|\+)Rover/);
  await expectOnly(page, /Range Rover/);
  await expect(box(page)).toHaveAccessibleName('Search cars: Range Rover');
  // Back from the new list goes to the list before the search, not to the screen.
  await page.goBack();
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(screen(page)).toBeHidden();
});

test('a car’s page says what its monthly estimate assumes, and the similar cars’ too', async ({
  page,
}) => {
  await page.goto('/search?q=range+rover');
  await titles(page).filter({ hasText: 'Range Rover' }).first().getByRole('link').click();
  await expect(page.getByRole('link', { name: /^Est\. \$/ })).toContainText(
    /\/mo with 10% down, 60 months at \d\.\d% APR/,
  );
  const similar = page.getByRole('region', { name: 'Similar cars' });
  await expect(similar.getByText(ESTIMATE_TERMS)).toBeVisible();
});

test('a choice that keeps the same list just takes the screen away', async ({ page }) => {
  await page.goto('/search?seller=dealer');
  await page.goto('/search');
  await openSearch(page);
  // No words, and no other change: the list as it is.
  await field(page).press('Enter');
  await expect(screen(page)).toBeHidden();
  await expect(page).toHaveURL(/\/search$/);
  // No second entry for the same list: Back goes to the one before.
  await page.goBack();
  await expect(page).toHaveURL(/\/search\?seller=dealer$/);
});

test('each page of the list starts at its top', async ({ page }) => {
  await page.goto('/search?nationwide=1');
  const next = page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Next' });
  await next.scrollIntoViewIfNeeded();
  await next.click();
  await expect(page).toHaveURL(/page=2/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(200);
});

test('a make, a body style or a filter keeps the rest of the search', async ({ page }) => {
  await page.goto('/search?q=old&model=m3&seller=dealer&sort=price_asc&page=2');
  await openSearch(page);
  // The words the list was searched for are in the box, and their cars under it.
  await expect(field(page)).toHaveValue('old');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'BMW', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?make=bmw&seller=dealer&sort=price_asc$/);
  await expect(screen(page)).toBeHidden();

  await openSearch(page);
  await page.getByRole('button', { name: 'SUV / Crossover' }).click();
  await expect(page).toHaveURL(/make=bmw&body=suv&body=crossover&seller=dealer&sort=price_asc$/);

  await openSearch(page);
  await page.getByRole('button', { name: 'Pickup Truck' }).click();
  await expect(page).toHaveURL(/make=bmw&body=pickup&seller=dealer/);

  // "View all" lists every make in the catalog; Escape closes that first, then the screen.
  await openSearch(page);
  const all = page.getByRole('dialog', { name: 'All makes' });
  await page.getByRole('button', { name: 'View all makes' }).click();
  await expect(all).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(all).toBeHidden();
  await expect(screen(page)).toBeVisible();
  await page.getByRole('button', { name: 'View all makes' }).click();
  await all.getByRole('searchbox', { name: 'Search makes' }).fill('porsch');
  await expect(all.getByRole('button', { name: 'Audi' })).toHaveCount(0);
  await all.getByRole('button', { name: 'Porsche' }).click();
  await expect(page).toHaveURL(/make=porsche&body=pickup&seller=dealer/);

  // Filters open over the screen with the words typed so far.
  await page.goto('/search');
  await openSearch(page);
  await field(page).fill('porsche 911');
  await page.getByRole('button', { name: /^Filters/ }).click();
  const filters = page.getByRole('search', { name: 'Filter cars' });
  await filters.getByText('Coupe', { exact: true }).click();
  await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/q=porsche(%20|\+)911.*body=coupe/);
  await expect(screen(page)).toBeHidden();
  await expectOnly(page, /Porsche 911/);
});

test('recent searches are kept with the account: remove, undo, clear, and run again', async ({
  page,
  browser,
}) => {
  await memberSignIn(page, 'buyer2@carza.test');
  await page.goto('/search');
  await openSearch(page);
  // Start from none, whatever an earlier run left.
  const clear = page.getByRole('button', { name: 'Clear all' });
  if (await clear.isVisible()) await clear.click();

  await field(page).fill('porsche 911');
  await field(page).press('Enter');
  await expect(page).toHaveURL(/q=porsche/);
  await openSearch(page);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Ford', exact: true }).click();
  await expect(page).toHaveURL(/make=ford/);

  // Kept with the account: still there after a reload, newest first.
  await page.reload();
  await openSearch(page);
  const recent = page.getByRole('region', { name: 'Recent searches' });
  await expect(recent.getByRole('button', { name: /^(Ford|porsche 911)$/ })).toHaveText([
    'Ford',
    'porsche 911',
  ]);
  await recent.getByRole('button', { name: 'Remove Ford from recent searches' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Search removed' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(recent.getByRole('button', { name: 'Ford', exact: true })).toBeVisible();
  await recent.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByRole('heading', { name: 'Recent searches' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();

  // Running one again restores its search on the Cars list.
  await page.getByRole('button', { name: 'porsche 911', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=porsche(%20|\+)911$/);
  await expectOnly(page, /Porsche 911/);

  // Another member never sees them.
  const other = await browser.newPage();
  await other.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(other, 'buyer3@carza.test');
  await other.goto('/search');
  await openSearch(other);
  await expect(other.getByRole('button', { name: 'porsche 911', exact: true })).toHaveCount(0);
  await other.close();
});

test('a slow answer never replaces a newer one, and Try again recovers from a failure', async ({
  page,
}) => {
  let fail = false;
  await page.route('**/api/marketplace/matches?**', async (route) => {
    const url = new URL(route.request().url());
    if (fail) return route.fulfill({ status: 500, body: '{}' });
    // The search for Porsche comes back long after the one typed over it.
    if (url.searchParams.get('q') === 'porsche') await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => undefined);
  });
  await page.goto('/search');
  await openSearch(page);
  await field(page).fill('porsche');
  await page.waitForRequest((r) => r.url().includes('q=porsche'));
  await field(page).fill('range rover');
  await expectOnly(page, /Range Rover/);
  await page.waitForTimeout(3000);
  await expectOnly(page, /Range Rover/);

  fail = true;
  await field(page).fill('range rover 2024');
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t load cars' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expectOnly(page, /Range Rover/);
});

test('a car opened from the matches comes back to the search screen', async ({ page }) => {
  await page.goto('/search');
  await openSearch(page);
  await field(page).fill('Range Rover');
  await expectOnly(page, /Range Rover/);
  await titles(page).first().click();
  await expect(page).toHaveURL(/\/listings\//);
  await page.goBack();
  await expect(screen(page)).toBeVisible();
  await expect(field(page)).toHaveValue('Range Rover');
  await expectOnly(page, /Range Rover/);
});
