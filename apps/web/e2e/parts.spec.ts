import { expect, test, type Locator, type Page } from '@playwright/test';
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
  // What Carza sells itself is featured above them (the owner's choice, 2026-12-16).
  const carzas = await page.getByRole('region', { name: 'Featured', exact: true }).boundingBox();
  const theirs = await picks.boundingBox();
  if (!carzas || !theirs) throw new Error('The front of Parts is missing a featured section.');
  expect(carzas.y + carzas.height).toBeLessThanOrEqual(theirs.y);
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
  // It is a catalog, not a checkout. A price is a seller's own (an approved parts business put its
  // price on the part: the owner, 2026-12-10), and says how many sell it; or it is Carza's, on what
  // Carza sells itself (the owner, 2026-12-16), and says so. There is nothing to buy with, and the
  // page says which is which.
  const prices = page.getByRole('main').getByText('$');
  await expect(prices.first()).toBeVisible();
  const lines = await prices.allTextContents();
  for (const line of lines)
    expect(line).toMatch(
      /^(From \$[\d,]+(\.\d\d)? · \d+ sellers?|\$[\d,]+(\.\d\d)? · Sold by Carza)$/,
    );
  expect(lines.filter((line) => line.endsWith('Sold by Carza'))).toEqual(['$9.99 · Sold by Carza']);
  await expect(
    page.getByRole('main').getByRole('button', { name: /cart|checkout|buy|order/i }),
  ).toHaveCount(0);
  await expect(page.getByText('A price marked “Sold by Carza” is Carza’s own.')).toBeVisible();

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

test('a part has a screen of its own: its price, whether it is listed for your car, and tabs', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');
  test.slow(); // signs in, adds cars, then goes through the store, a part and the garage

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  const car = '2019 Subaru WRX';
  const main = page.getByRole('main');

  // Start from a build without the part, whatever an earlier run left behind.
  await page.goto('/account/garage');
  await page.locator('main a[href^="/garage/"]', { hasText: 'WRX' }).first().click();
  await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
  const garageCar = page.url();
  const onBuild = page.getByRole('button', { name: 'Remove COBB Accessport' });
  await expect(page.getByRole('heading', { name: 'Parts that fit' })).toBeVisible();
  for (let left = await onBuild.count(); left > 0; left--) {
    await onBuild.first().click();
    await expect(onBuild).toHaveCount(left - 1);
  }

  // --- From the store, a card opens the part's screen, and it keeps to the Primary vehicle.
  await page.goto('/parts/all');
  await page
    .getByRole('region', { name: `Featured for your ${car}` })
    .getByRole('link', { name: /Accessport/ })
    .click();
  await expect(page).toHaveURL(/\/parts\/p\/cobb-accessport$/);
  await expect(main.getByRole('heading', { name: 'Accessport', level: 1 })).toBeVisible();
  // In the cards' own careful words: Carza lists a part for a car, it does not verify the fit.
  await expect(main.getByText(`Listed for your ${car}`)).toBeVisible();
  // The way back is the X, and it is the store.
  await expect(main.getByRole('link', { name: 'All parts' })).toHaveAttribute('href', '/parts/all');

  // --- The tabs: what it is, what it is listed for, who sells it. One panel at a time.
  const tabs = main.getByRole('tablist', { name: 'About this part' });
  const tab = (name: string | RegExp) => tabs.getByRole('tab', { name });
  const panel = main.getByRole('tabpanel');
  await expect(tabs.getByRole('tab')).toHaveText(['Details', 'Fits', /^Sellers \(\d+\)$/]);
  await expect(tab('Details')).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText('Handheld tuner');
  // A tap before the page's script has loaded does nothing: tap until the tab is the open one.
  await expect(async () => {
    await tab('Fits').click();
    await expect(tab('Fits')).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(panel).toHaveCount(1);
  await expect(panel.getByRole('listitem').filter({ hasText: 'Subaru WRX' })).toHaveText(
    /^Subaru WRX, \d{4}–\d{4}$/,
  );
  await expect(panel).toContainText('not a verified fitment check');
  await expect(panel).not.toContainText('Handheld tuner');
  // By keyboard: the arrows move along the tabs and open each, and wrap at the ends.
  await tab('Fits').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab(/^Sellers/)).toBeFocused();
  await expect(tab(/^Sellers/)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(tab('Details')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(/^Sellers/)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Fits')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tab(/^Sellers/)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tab('Details')).toHaveAttribute('aria-selected', 'true');

  // --- "I have this" puts the part on that car's build, as My Garage does.
  await main.getByRole('button', { name: 'I have this' }).click();
  await expect(main.getByText('On your build')).toBeVisible();
  await expect(main.getByRole('button', { name: 'I have this' })).toHaveCount(0);
  await page.goto(garageCar);
  await expect(onBuild).toBeVisible();
  await page.goto('/parts/p/cobb-accessport');
  await expect(main.getByText('On your build')).toBeVisible();

  // --- A part that isn't listed for the car says so, and isn't offered for its build.
  await page.goto('/parts/p/borla-atak-catback');
  await expect(main.getByText(`Not listed for your ${car}`)).toBeVisible();
  await expect(main.getByRole('button', { name: 'I have this' })).toHaveCount(0);
  // One listed for any car says that, with the years where its list has them.
  await page.goto('/parts/p/bluedriver-obd2');
  await expect(main.getByText('Fits any car, 1996 and newer', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'I have this' })).toBeVisible();

  // --- With no vehicle chosen, only a part for any car has anything to say, and nothing is "yours".
  await page.goto('/parts/p/cobb-accessport?car=all');
  await expect(main.getByText(/Listed for your|Not listed for your|Fits any car/)).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'I have this' })).toHaveCount(0);
  await expect(main.getByText('On your build')).toHaveCount(0);
  await page.goto('/parts/p/meguiars-gold-class-wash?car=all');
  await expect(main.getByText('Fits any car', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'I have this' })).toHaveCount(0);

  // --- What Carza sells itself is listed for the car like any part for every car, and is nobody's
  // to have yet: it isn't on sale.
  await page.goto('/parts/p/carza-air-freshener');
  await expect(main.getByText('Fits any car', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Coming soon' })).toBeDisabled();
  await expect(main.getByRole('button', { name: 'I have this' })).toHaveCount(0);
  await page.goto('/parts/p/cobb-accessport?car=all');
  // The X carries that choice back to the store.
  await expect(main.getByRole('link', { name: 'All parts' })).toHaveAttribute(
    'href',
    '/parts/all?car=all',
  );

  // --- And it fits the narrowest phones.
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/parts/p/cobb-accessport');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test('what Carza sells itself is featured in Parts with Carza’s price, and can’t be ordered yet', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');
  const main = page.getByRole('main');
  /** Whether every picture under `within` has arrived and has something in it. */
  const picturesLoaded = (within: Locator) =>
    within
      .locator('img')
      .evaluateAll(
        (imgs) =>
          imgs.length > 0 &&
          imgs.every(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
          ),
      );

  // --- The front of Parts, for a visitor with no account: the air freshener, featured (the owner,
  // 2026-12-16: "featured in the parts section, sold by Carza. Price: $9.99").
  await page.goto('/parts');
  const featured = page.getByRole('region', { name: 'Featured', exact: true });
  const card = featured.getByRole('link', { name: /Air freshener/ });
  await expect(featured.getByRole('listitem')).toHaveCount(1);
  await expect(card).toContainText('$9.99 · Sold by Carza');
  await expect(card).toContainText('Coming soon');
  await expect(card).toHaveAttribute('href', '/parts/p/carza-air-freshener');
  await expect.poll(() => picturesLoaded(card)).toBe(true);
  // It comes before the categories.
  const below = await page.getByRole('heading', { name: 'Browse by category' }).boundingBox();
  const above = await featured.boundingBox();
  if (!above || !below) throw new Error('The front of Parts is missing a section.');
  expect(above.y + above.height).toBeLessThanOrEqual(below.y);

  // --- Its own screen: Carza's picture and price, and no way to order, because there is none yet.
  await card.click();
  await expect(page).toHaveURL(/\/parts\/p\/carza-air-freshener$/);
  await expect(main.getByRole('heading', { name: 'Air freshener', level: 1 })).toBeVisible();
  await expect.poll(() => picturesLoaded(main)).toBe(true);
  await expect(main.getByRole('img', { name: 'Carza Air freshener' })).toBeVisible();
  await expect(main.getByText('$9.99', { exact: true })).toBeVisible();
  await expect(main.getByText('Sold by Carza', { exact: true })).toBeVisible();
  await expect(main.getByText('Fits any car', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Coming soon' })).toBeDisabled();
  await expect(main.getByText('Carza isn’t taking orders for this yet.')).toBeVisible();
  // Nothing to buy with, nowhere else to buy it, and nobody else sells it.
  await expect(main.getByRole('button', { name: /cart|checkout|buy|order/i })).toHaveCount(0);
  await expect(main.getByRole('link', { name: /Buy on|Find prices online/ })).toHaveCount(0);
  await expect(main.getByRole('tab')).toHaveText(['Details', 'Fits']);
  await expect(main.getByText(/Verified seller|No seller on Carza/)).toHaveCount(0);
  // Its scent, by the name the owner gave it.
  await expect(main.getByRole('tabpanel')).toContainText('Scent: Original');

  // --- On its shelf in All parts it is a card like the others, with its picture and Carza's price.
  await page.goto('/parts/all');
  const shelved = page
    .getByRole('region', { name: 'Interior', exact: true })
    .getByRole('link', { name: /Air freshener/ });
  await expect(shelved).toContainText('$9.99 · Sold by Carza');
  await expect(shelved).toContainText('Coming soon');
  await expect(shelved).toHaveAttribute('href', '/parts/p/carza-air-freshener');
  // The shelf is far down the page, and a picture off the screen isn't fetched until it is near.
  await shelved.scrollIntoViewIfNeeded();
  await expect.poll(() => picturesLoaded(shelved)).toBe(true);

  // --- The card keeps the vehicle picked for this visit, as every card in Parts does.
  await page.goto('/parts?car=all');
  await expect(featured.getByRole('link', { name: /Air freshener/ })).toHaveAttribute(
    'href',
    '/parts/p/carza-air-freshener?car=all',
  );

  // --- And it fits the narrowest phones.
  for (const path of ['/parts', '/parts/p/carza-air-freshener']) {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} at 320px`).toBeLessThanOrEqual(0);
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

// My Garage and the car pages are in both builds, so this one runs in the launch build too.
test('My Garage’s “Parts that fit” leaves out what Carza sells itself', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  test.slow(); // signs in and adds cars

  await signIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  await page.goto('/account/garage');
  await page.locator('main a[href^="/garage/"]', { hasText: 'WRX' }).first().click();
  await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Parts that fit' })).toBeVisible();
  // That list sends people to other stores for a price: a part for any car is on it, and what Carza
  // sells itself is not.
  await expect(main.getByRole('heading', { name: 'Bluetooth OBD2 scanner' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Air freshener' })).toHaveCount(0);
});
