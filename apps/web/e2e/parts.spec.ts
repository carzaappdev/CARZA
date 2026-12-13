import { expect, test, type Page } from '@playwright/test';
import { memberSignIn as signIn } from './helpers';

// Parts and Services are sections of Marketplace in the full-experience development build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build hides the routes, so this spec skips itself there.

// Enough cars that the vehicle buttons can't share one row of a phone. The trim and the nickname have no
// spaces, so they only stay inside the card by breaking mid-word.
const CARS = [
  { year: '2019', make: 'Subaru', model: 'WRX', trim: 'LimitedPlatinumUltimateTouringEdition' },
  { year: '2021', make: 'Mazda', model: 'MX-5 Miata' },
  {
    year: '2020',
    make: 'Toyota',
    model: 'Tacoma',
    nickname: 'OverlanderThatGoesAbsolutelyEverywhere',
  },
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Adds cars until the garage has `CARS.length`, so reruns start from the same state. */
async function fillGarage(page: Page) {
  await page.goto('/account/garage');
  const have = await page.locator('main a[href^="/garage/"]').count();
  for (const car of CARS.slice(have)) {
    await page.goto('/account/garage/new');
    await page.getByLabel('Year').selectOption(car.year);
    await page.getByLabel('Make').selectOption({ label: car.make });
    await page.getByLabel('Model').selectOption({ label: car.model });
    if (car.trim) await page.getByLabel('Trim').fill(car.trim);
    if (car.nickname) await page.getByLabel('Nickname').fill(car.nickname);
    await page.getByRole('button', { name: 'Add to garage' }).click();
    await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
  }
}

test('the Selected Vehicle card wraps its vehicle buttons instead of scrolling sideways', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');
  test.slow(); // signs in, adds cars, then loads the screen at four widths

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);

  const change = page.getByRole('navigation', { name: 'Change vehicle' });
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/parts');
    await expect(change.getByRole('link')).toHaveCount(CARS.length + 1);

    const layout = await change.evaluate((nav) => {
      const card = nav.closest('section');
      const edge = card?.getBoundingClientRect();
      // The vehicle name, its status line and every button.
      const text = [...(card?.querySelectorAll('p, a') ?? [])];
      const buttons = [...nav.querySelectorAll('a')];
      const page = document.documentElement;
      return {
        scrollsSideways: nav.scrollWidth > nav.clientWidth + 1,
        outsideCard: text.filter((el) => {
          const box = el.getBoundingClientRect();
          return !edge || box.left < edge.left || box.right > edge.right;
        }).length,
        textCutOff: text.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
        rows: new Set(buttons.map((a) => Math.round(a.getBoundingClientRect().top))).size,
        pageScrollsSideways: page.scrollWidth > page.clientWidth + 1,
      };
    });
    expect(layout, `at ${width}px`).toMatchObject({
      scrollsSideways: false,
      outsideCard: 0,
      textCutOff: 0,
      pageScrollsSideways: false,
    });
    expect(layout.rows, `rows at ${width}px`).toBeGreaterThan(1);
  }

  // Choosing a vehicle still works, and leaves the Primary vehicle alone.
  await expect(page.getByText('Primary vehicle')).toBeVisible();
  await change.getByRole('link', { name: 'All vehicles' }).click();
  await expect(page).toHaveURL(/\/parts\?car=all$/);
  await expect(change.getByRole('link', { name: 'All vehicles' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await change.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(page.getByText('Primary vehicle')).toBeVisible();
});

test('the Selected Vehicle card leaves room between its title and the line under it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');

  // A visitor has chosen no car: the card says "All vehicles", and how to change that.
  await page.goto('/parts');
  const card = page.getByRole('region', { name: 'Selected vehicle' });
  const sentence = card.getByText(/^Add a car to My Garage/);
  await expect(sentence).toBeVisible();
  const title = await card.getByText('All vehicles', { exact: true }).boundingBox();
  const line = await sentence.boundingBox();
  if (!title || !line) throw new Error('The card’s title and its line are not shown.');
  // Mahdy, 2026-12-13: at 2px the two lines read as too close together. They are 6px apart now; the
  // floor sits just under that, because a phone reports its boxes in fractions of a pixel.
  expect(line.y - (title.y + title.height)).toBeGreaterThanOrEqual(5);
});

test('Marketplace has Cars, Parts and Services as three tabs, with no second switch inside', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');

  await page.goto('/search');
  const tabs = page.getByRole('navigation', { name: 'Marketplace' });
  await expect(tabs.getByRole('link')).toHaveText(['Cars', 'Parts', 'Services']);
  await expect(tabs.getByRole('link', { name: 'Cars' })).toHaveAttribute('aria-current', 'page');

  await tabs.getByRole('link', { name: 'Parts' }).click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(tabs.getByRole('link', { name: 'Parts' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Find the right parts' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Parts and services' })).toHaveCount(0);

  await tabs.getByRole('link', { name: 'Services' }).click();
  await expect(page).toHaveURL(/\/parts\/services$/);
  await expect(tabs.getByRole('link', { name: 'Services' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Find the right service.' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Parts and services' })).toHaveCount(0);

  // Parts and Services add no tab of their own (the bar's six are fixed), and all three sections
  // belong to Marketplace.
  const bar = page.getByRole('navigation', { name: 'Main' });
  await expect(bar.getByRole('link')).toHaveCount(6);
  await expect(bar.getByRole('link', { name: 'Marketplace' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('parts are laid out like a store, with the Primary vehicle’s parts featured', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');
  test.slow(); // signs in, adds cars, then loads the store at two widths

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  // The first car added becomes the Primary vehicle.
  const car = '2019 Subaru WRX';

  // --- The Parts tab opens on a featured row for the Primary vehicle.
  await page.goto('/parts');
  const picks = page.getByRole('region', { name: `Featured for your ${car}` });
  await expect(picks.getByRole('listitem').first()).toBeVisible();
  expect(await picks.getByRole('listitem').count()).toBeLessThanOrEqual(4);
  await expect(picks.getByText('Fits any car')).toHaveCount(0);

  // --- All parts: the same car's parts first, then the whole catalog on shelves by category.
  await picks.getByRole('link', { name: 'See all' }).click();
  await expect(page).toHaveURL(/\/parts\/all$/);
  await expect(page.getByRole('heading', { name: 'All parts', level: 1 })).toBeVisible();
  const featured = page.getByRole('region', { name: `Featured for your ${car}` });
  await expect(featured.getByRole('listitem').first()).toContainText('Listed for this');
  await expect(featured.getByText('Fits any car')).toHaveCount(0);
  for (const shelf of [
    'Wheels & Tires',
    'Performance',
    'Exterior',
    'Interior',
    'Maintenance',
    'Accessories',
  ])
    await expect(page.getByRole('region', { name: shelf, exact: true })).toBeVisible();
  // A part that fits any car sits on its shelf and says so.
  await expect(
    page
      .getByRole('region', { name: 'Maintenance', exact: true })
      .getByText('Fits any car')
      .first(),
  ).toBeVisible();
  // It is a catalog, not a checkout. The only prices are sellers' own (an approved parts business put
  // its price on the part: the owner, 2026-12-10), each says how many sell it, there is nothing to
  // buy with, and the page says who doesn't sell parts.
  const prices = page.getByRole('main').getByText('$');
  await expect(prices.first()).toBeVisible();
  for (const line of await prices.allTextContents())
    expect(line).toMatch(/^From \$[\d,]+(\.\d\d)? · \d+ sellers?$/);
  await expect(
    page.getByRole('main').getByRole('button', { name: /cart|checkout|buy|order/i }),
  ).toHaveCount(0);
  await expect(page.getByText('Carza doesn’t sell parts.')).toBeVisible();

  // --- With no car chosen nothing is featured, and the shelves are all still there.
  await page
    .getByRole('navigation', { name: 'Change vehicle' })
    .getByRole('link', { name: 'All vehicles' })
    .click();
  await expect(page).toHaveURL(/\/parts\/all\?car=all$/);
  await expect(page.getByRole('region', { name: /^Featured for your/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Performance', exact: true })).toBeVisible();

  // --- And it fits the narrowest phones.
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/parts/all');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `at ${width}px`).toBeLessThanOrEqual(0);
  }
});

// My Garage and the car pages are in both builds, so this one runs in the launch build too.
test('long car names never make the garage scroll sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  test.slow(); // signs in, adds cars, then loads each car's page

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/account/garage');
  const cars = await page
    .locator('main a[href^="/garage/"]')
    .evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href') ?? ''))]);
  expect(cars.length).toBeGreaterThanOrEqual(CARS.length);

  for (const path of ['/account/garage', ...cars]) {
    await page.goto(path);
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(spill, `${path} scrolls sideways at 320px`).toBeLessThanOrEqual(0);
  }
});
