import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { memberSignIn, storePhoto } from './helpers';

// Dealer inventory is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build
// hides it, so this spec skips itself there.
//
// It follows one car from a dealer's Add Vehicle form to the public Marketplace and back out again:
// added with photos → on the Marketplace → paused (gone) → reactivated (back) → sold (gone, kept in
// the dealer's Past list with where and for how much it sold) → the sale undone → deleted.
const PASSWORD = 'password1234';
const DEALER = 'lakeside-owner@carza.test';
const BUYER = 'buyer2@carza.test';

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser. It is 8 by 6
// (4:3), a different shape from the 3:2 frames the app shows photos in, as some real photos are.
const photo = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  page.on('dialog', (dialog) => void dialog.accept());
});

async function dealerLogIn(page: Page) {
  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill(DEALER);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
}

/**
 * None of a car's photo is cut off at the edges (Mahdy, 2026-12-12): it is shown whole, in a 3:2
 * frame, the shape most dealers' photos have. `image` fills its frame, so its box is the frame's.
 */
async function expectWholePhoto(image: Locator) {
  await expect(image).toBeVisible();
  const shown = await image.evaluate((img) => {
    const box = img.getBoundingClientRect();
    return { fit: getComputedStyle(img).objectFit, frame: box.width / box.height };
  });
  expect(shown.fit).toBe('contain');
  expect(shown.frame).toBeCloseTo(3 / 2, 1);
}

/** What a signed-out visitor finds: is the car in Marketplace search, and does its own page show it? */
const asVisitor = async (browser: Browser, listingPath: string) => {
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await visitor.goto('/search?make=ferrari&sort=newest');
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
  // Any link to the car counts as being in search, wherever on the page it is.
  const link = visitor.locator(`a[href="${listingPath}"]`);
  const inSearch = (await link.count()) > 0;
  if (inSearch) {
    await expectWholePhoto(
      visitor.getByRole('article').filter({ has: link }).getByRole('img').first(),
    );
  }
  await visitor.goto(listingPath);
  // Either the car, or the not-found page (a paused car simply isn't there for the public).
  // The page's own heading: another car of the same model may be among the similar cars below it.
  const car = visitor.getByRole('heading', { level: 1, name: /2022 Ferrari Roma/ });
  const gone = visitor.getByRole('heading', { name: /not found/i });
  await expect(car.or(gone).first()).toBeVisible();
  const pageShowsCar = await car.isVisible();
  await context.close();
  return { inSearch, pageShowsCar };
};

/**
 * A car's photos move by swiping them or by the two arrows over them, and the arrows are bare: just
 * the arrow, with no button drawn behind it.
 */
async function expectPhotoArrows(page: Page) {
  const gallery = page.getByRole('region', { name: /photos$/ });
  const counter = gallery.getByText(/^\d+ \/ \d+$/);
  const previous = gallery.getByRole('button', { name: 'Previous photo' });
  const next = gallery.getByRole('button', { name: 'Next photo' });
  for (const arrow of [previous, next]) {
    await expect(arrow).toBeVisible();
    expect(
      await arrow.evaluate((button) => {
        const style = getComputedStyle(button);
        return [style.backgroundColor, style.boxShadow];
      }),
    ).toEqual(['rgba(0, 0, 0, 0)', 'none']);
  }
  await expect(counter).toHaveText('1 / 2');
  await next.click();
  await expect(counter).toHaveText('2 / 2');
  await previous.click();
  await expect(counter).toHaveText('1 / 2');
  // A swipe is a sideways scroll of the strip of photos.
  await gallery
    .locator('.snap-x')
    .evaluate((strip) => strip.scrollTo({ left: strip.clientWidth, behavior: 'instant' }));
  await expect(counter).toHaveText('2 / 2');
}

test('a car goes from Add Vehicle to the Marketplace, and comes off it when paused or sold', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow(); // uploads, and the Marketplace checked five times as a second visitor

  const stock = `E2E${Date.now().toString(36).toUpperCase()}`;
  const vin = Date.now().toString().padStart(17, 'E2E');
  const asked: string[] = [];
  page.on('dialog', (dialog) => asked.push(dialog.message()));
  await dealerLogIn(page);

  // --- The approved dashboard: tiles, tools, activity.
  await expect(page.getByText('Active listings')).toBeVisible();
  await expect(page.getByRole('link', { name: /Manage Inventory/ })).toBeVisible();
  await page.getByRole('link', { name: '+ Add Vehicle' }).click();

  // --- Add Vehicle: nothing is saved until the required details are right.
  await expect(page.getByRole('heading', { name: 'Add Vehicle' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Inventory' }).click();
  await expect(page.getByText('Enter the model year.')).toBeVisible();
  await expect(page.getByText('Enter your stock number.')).toBeVisible();
  await page.getByLabel('Year').fill('2022');
  await page.getByLabel('Make').selectOption({ label: 'Ferrari' });
  await page.getByLabel('Model').selectOption({ label: 'Roma' });
  await page.getByLabel('Stock number').fill(stock);
  await page.getByLabel('VIN').fill(vin);
  await page.getByLabel('Mileage').fill('2,482');
  await page.getByLabel('Asking price (USD)').fill('459,950');
  await page.getByRole('button', { name: 'Add to Inventory' }).click();

  // --- Its own page: photos, with a cover that can be changed and survives a reload.
  await expect(page.getByText('Added to your inventory. Now add its photos.')).toBeVisible();
  await expect(page).toHaveURL(/\/inventory\/[0-9a-f-]{36}\?added=1$/);
  const listingId = /\/inventory\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  const listingPath = `/listings/${listingId}`;
  await page
    .getByLabel('Choose photos to add')
    .setInputFiles([photo('front.png'), photo('side.png')]);
  const photos = page.locator('ul li img[alt*="photo"]');
  await expect(photos).toHaveCount(2);
  const firstBefore = await photos.first().getAttribute('src');
  await page.getByRole('button', { name: 'Make photo 2 the cover' }).click();
  await expect(page.getByText('Cover photo changed.')).toBeVisible();
  await page.reload();
  await expect(photos).toHaveCount(2);
  expect(await photos.first().getAttribute('src')).not.toBe(firstBefore);
  // Where their files are, for anyone who has the address.
  const files = await photos.evaluateAll((all) =>
    all.map((img) => new URL((img as HTMLImageElement).src).searchParams.get('url') ?? ''),
  );
  const open = (addresses: string[]) =>
    Promise.all(addresses.map(async (address) => (await page.request.get(address)).ok()));
  expect(await open(files)).toEqual([true, true]);

  // --- On the Marketplace for everyone.
  expect(await asVisitor(browser, listingPath)).toEqual({ inSearch: true, pageShowsCar: true });

  // --- A signed-in member's visit is counted, once.
  const context = await browser.newContext();
  const buyer = await context.newPage();
  await buyer.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(buyer, BUYER);
  for (let visit = 0; visit < 2; visit++) {
    await buyer.goto(listingPath);
    await expect(buyer.getByRole('heading', { level: 1, name: /2022 Ferrari Roma/ })).toBeVisible();
    if (visit === 0) {
      await expectWholePhoto(
        buyer
          .getByRole('region', { name: /photos$/ })
          .getByRole('img')
          .first(),
      );
      await expectPhotoArrows(buyer);
    }
    await buyer.waitForTimeout(2600);
  }
  await context.close();

  // --- Inventory: the car is on the Active tab with its one view.
  await page.getByRole('link', { name: 'Back to inventory' }).click();
  const search = page.getByLabel('Search inventory by car or stock number');
  await search.fill(stock);
  const card = page.getByRole('listitem').filter({ hasText: stock });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('2022 Ferrari Roma');
  await expect(card).toContainText('$459,950');
  await expect(card).toContainText('2,482 miles · 1 view · Stock');

  // --- Pause: off the Marketplace at once, kept under Paused.
  await card.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText(/^Paused\. It’s off the Marketplace/)).toBeVisible();
  await expect(card).toHaveCount(0); // not on the Active tab any more
  await page.getByRole('tab', { name: /^Paused/ }).click();
  await expect(card).toHaveCount(1);
  expect(await asVisitor(browser, listingPath)).toEqual({ inSearch: false, pageShowsCar: false });

  // --- Reactivate: back on.
  await card.getByRole('button', { name: 'Reactivate' }).click();
  await expect(page.getByText(/^Reactivated/)).toBeVisible();
  await page.getByRole('tab', { name: /^Active/ }).click();
  await expect(card).toHaveCount(1);
  expect(await asVisitor(browser, listingPath)).toEqual({ inSearch: true, pageShowsCar: true });

  // --- Record Sale: sold elsewhere, for less than asking.
  await card.getByRole('link', { name: 'Record Sale' }).click();
  await expect(page.getByRole('heading', { name: 'Record Sale' })).toBeVisible();
  await page.getByLabel('Sale price (USD)').fill('449,000');
  await page.getByRole('button', { name: 'Sold elsewhere' }).click();
  await page.getByRole('button', { name: 'Record Sale' }).click();
  await expect(page.getByText('Sale recorded. The car is in Past / Sold.')).toBeVisible();
  // It asked first, naming the car, the place and the price.
  expect(asked).toEqual(['Record this sale?\n\n2022 Ferrari Roma\nSold elsewhere · $449,000']);
  await expect(page).toHaveURL(/\/inventory\?tab=sold$/);
  await search.fill(stock);
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Sold elsewhere · $449,000');
  await expect(card.getByRole('button')).toHaveCount(0); // nothing left to do to a sold car
  await expect(card.getByRole('link', { name: 'Record Sale' })).toHaveCount(0);

  // Sold: not offered on the Marketplace; its page stays up and says so.
  expect(await asVisitor(browser, listingPath)).toEqual({ inSearch: false, pageShowsCar: true });
  await page.goto(listingPath);
  await expect(page.getByText('This car has been sold.')).toBeVisible();

  // It can't be sold a second time: the sale screen sends you back to the car.
  await page.goto(`${new URL(page.url()).origin}/dealer`);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  const dealership = new URL(page.url()).pathname.split('/')[2];
  await page.goto(`/dealer/${dealership}/inventory/${listingId}/sale`);
  await expect(page).toHaveURL(new RegExp(`/inventory/${listingId}$`));
  await expect(page.getByText(/^Sold elsewhere · \$449,000 · /)).toBeVisible();

  // The whole story is in the car's history.
  const history = page.locator('main ol').last();
  for (const line of [
    'Vehicle added and published',
    'Photos added',
    'Photos reordered',
    'Listing paused',
    'Listing reactivated',
    '2022 Ferrari Roma marked sold',
  ])
    await expect(history).toContainText(line);

  // --- A mistake: the owner undoes the sale, and the car is back under Paused.
  await page.getByRole('button', { name: 'Undo Sale' }).click();
  await expect(page.getByText(/^Sale undone\. The car is paused/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible();
  await expect(history).toContainText('2022 Ferrari Roma sale undone');
  await expect(page.getByText(/^Sold elsewhere · \$449,000 · /)).toHaveCount(0);

  // --- The same VIN on a second car: refused, naming the car that has it.
  await page.goto(`/dealer/${dealership}/inventory/new`);
  await page.getByLabel('Year').fill('2022');
  await page.getByLabel('Make').selectOption({ label: 'Ferrari' });
  await page.getByLabel('Model').selectOption({ label: 'Roma' });
  await page.getByLabel('Stock number').fill(`${stock}B`);
  await page.getByLabel('VIN').fill(vin);
  await page.getByLabel('Mileage').fill('2,482');
  await page.getByLabel('Asking price (USD)').fill('459,950');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(
    page.getByText(`That VIN is already on your 2022 Ferrari Roma (stock ${stock}).`),
  ).toBeVisible();
  await page.getByLabel('VIN').fill('');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page).toHaveURL(/\?added=1$/);

  // --- Deleted, each from its own page: the draft, then the car that has been on sale. Their photos
  // no longer open for anyone.
  const draftPhoto = page.getByLabel('Choose photos to add');
  const draftFile = await storePhoto(page, draftPhoto, 'listing-photos');
  await expect(photos).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Draft deleted.')).toBeVisible();
  await expect(page).toHaveURL(/\/inventory$/);
  expect(await open([draftFile])).toEqual([false]);
  expect(await open(files)).toEqual([true, true]);
  await page.goto(`/dealer/${dealership}/inventory/${listingId}`);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/^Deleted\. It’s off the Marketplace/)).toBeVisible();
  await expect(page).toHaveURL(/\/inventory$/);
  await page.getByRole('tab', { name: /^All/ }).click();
  await search.fill(stock);
  await expect(card).toHaveCount(0);
  expect(await asVisitor(browser, listingPath)).toEqual({ inSearch: false, pageShowsCar: false });
  expect(await open(files)).toEqual([false, false]);
  await page.goto(`/dealer/${dealership}/inventory/${listingId}`);
  await expect(page.getByText('This car has no photos.')).toBeVisible();
  await expect(history).toContainText('Listing removed');
});

test('the dealer screens fit a 320px phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');

  await dealerLogIn(page);
  const base = new URL(page.url()).pathname;
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['', '/inventory', '/inventory?tab=sold', '/inventory/new', '/activity']) {
    await page.goto(base + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `${path || 'dashboard'} at 320px`,
    ).toBeLessThanOrEqual(1);
  }
});
