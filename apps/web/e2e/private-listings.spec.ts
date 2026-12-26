import { expect, test, type Browser, type Page } from '@playwright/test';
import { memberSignIn, ownColour, sendRemovalRequest, storePhoto } from './helpers';

// Members with Carza's badge sell their own cars (Mahdy, 2026-12-14): blue-badge members only, five
// cars at a time, reached by Carza messages and, if the seller wants, by phone. Part of the full app
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides it, so this spec skips itself there.
const SELLER = 'demo-owner@carza.test'; // has the badge, and no cars of their own
// No badge, and no cars of their own. (The sample members who have cars got them before the rule,
// as sample data: one of those without a badge still finds Your listings in their menu.)
const NO_BADGE = 'metro-staff@carza.test';
const BUYER = 'buyer2@carza.test';
const FULL = 'buyer1@carza.test'; // has the badge, and more sample cars than a member may list
const PHONE = '(801) 555-0100';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  // "Mark as sold" and "Remove" ask first.
  page.on('dialog', (dialog) => void dialog.accept());
});

const newPage = async (browser: Browser) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  return page;
};

/** Whether a signed-out visitor finds the car: its own page, or the not-found page. */
const visitorSeesCar = async (browser: Browser, listingPath: string, title: RegExp) => {
  const visitor = await newPage(browser);
  await visitor.goto(listingPath);
  const car = visitor.getByRole('heading', { level: 1, name: title });
  const gone = visitor.getByRole('heading', { name: /not found/i });
  await expect(car.or(gone).first()).toBeVisible();
  const seen = await car.isVisible();
  await visitor.context().close();
  return seen;
};

/** Fills in "Sell your car" and saves it: a draft, on its own page. Answers with the listing's id. */
async function addCar(page: Page, trim: string) {
  await page.getByLabel('Year').fill('2019');
  await page.getByLabel('Make').selectOption({ label: 'BMW' });
  await page.getByLabel('Model').selectOption({ label: 'M3' });
  await page.getByLabel('Trim').fill(trim);
  await page.getByLabel('Mileage').fill('41,200');
  await page.getByLabel('Asking price (USD)').fill('34,500');
  await page.getByLabel('ZIP code').fill('84101');
  await page.getByLabel('Phone').fill(PHONE);
  await page.getByRole('button', { name: 'Save and add photos' }).click();
  await expect(page.getByText('Saved as a draft. Add photos, then put it on sale.')).toBeVisible();
  await expect(page).toHaveURL(/\/account\/listings\/[0-9a-f-]{36}\/edit\?added=1$/);
  return /\/listings\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
}

/** Adds a photo to the car on the page, and answers with the address anyone can open it at. */
async function addPhoto(page: Page) {
  const input = page.getByLabel('Choose photos to add');
  const address = await storePhoto(page, input, 'listing-photos', ownColour());
  await expect(page.locator('ul li img[alt*="photo"]')).toHaveCount(1);
  return address;
}

const opensAt = async (page: Page, address: string) => (await page.request.get(address)).ok();

test('a verified member sells their own car, and a buyer reaches them', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');
  test.slow(); // an upload, and the car looked at by three other people

  // The trim tells this run's car from any other, in search and in messages.
  const trim = `E2E ${Date.now().toString(36)}`;
  const title = new RegExp(`2019 BMW M3`);
  await memberSignIn(page, SELLER);

  // --- Marketplace → Cars has the way in, for a member with the badge.
  await page.goto('/search');
  await page.getByRole('link', { name: 'Sell your car' }).click();
  await expect(page.getByRole('heading', { name: 'Sell your car', level: 1 })).toBeVisible();
  await expect(page.getByText(/can take a dealer license\. In Utah/)).toBeVisible();

  // --- Nothing is saved until the details are right.
  await page.getByRole('button', { name: 'Save and add photos' }).click();
  await expect(page.getByText('Enter the model year.')).toBeVisible();
  await expect(page.getByText('Enter a 5-digit ZIP code.')).toBeVisible();
  // A member's car has no stock number and no condition: those are a dealer's.
  await expect(page.getByLabel('Stock number')).toHaveCount(0);
  await expect(page.getByLabel('Condition')).toHaveCount(0);
  const listingId = await addCar(page, trim);

  // --- Its own page: a draft, which only the seller sees, and which needs a photo to go on sale.
  const listingPath = `/listings/${listingId}`;
  expect(await visitorSeesCar(browser, listingPath, title)).toBe(false);
  await page.getByRole('button', { name: 'Put on sale' }).click();
  await expect(
    page.getByText('Add at least one photo before you put this car on sale.'),
  ).toBeVisible();
  const photo = await addPhoto(page);
  await page.getByRole('button', { name: 'Put on sale' }).click();
  await expect(page.getByText('Your car is on sale.')).toBeVisible();
  // What was typed is what was saved: the place and the phone number come back on the form.
  await page.reload();
  await expect(page.getByLabel('ZIP code')).toHaveValue('84101');
  await expect(page.getByLabel('Phone')).toHaveValue(PHONE);

  // --- In the Marketplace for everyone: a private seller's car, by city, with no phone number for
  // a visitor, who is asked to sign in to write to the seller.
  const visitor = await newPage(browser);
  await visitor.goto(`/search?q=${encodeURIComponent(`BMW M3 ${trim}`)}`);
  const card = visitor
    .getByRole('article')
    .filter({ has: visitor.locator(`a[href="${listingPath}"]`) });
  await expect(card).toContainText('Private seller');
  await visitor.goto(listingPath);
  await expect(visitor.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const sellerCard = visitor.getByRole('region', { name: 'Avery Collins' });
  await expect(sellerCard).toContainText('Private seller');
  await expect(sellerCard).toContainText('Salt Lake City, UT');
  await expect(sellerCard.getByRole('link', { name: /Avery Collins/ })).toHaveAttribute(
    'href',
    '/u/demo_owner',
  );
  await expect(visitor.getByText(PHONE)).toHaveCount(0);
  await expect(visitor.getByRole('link', { name: /^Call/ })).toHaveCount(0);
  await expect(visitor.getByRole('link', { name: 'Message seller' })).toHaveAttribute(
    'href',
    `/sign-in?next=${encodeURIComponent(listingPath)}`,
  );
  await visitor.context().close();

  // --- A signed-in member sees the number, and writes to the seller in Carza messages.
  const buyer = await newPage(browser);
  await memberSignIn(buyer, BUYER);
  await buyer.goto(listingPath);
  await expect(buyer.getByRole('link', { name: `Call ${PHONE}` })).toHaveAttribute(
    'href',
    'tel:8015550100',
  );
  // Taking a car off Carza is for Carza's admins.
  await expect(buyer.getByRole('button', { name: /Carza admin/ })).toHaveCount(0);
  await buyer.getByRole('button', { name: 'Message seller' }).click();
  const dialog = buyer.getByRole('dialog', { name: 'Message Avery Collins' });
  // The message names the car: a seller may have several.
  const hello = `Hi, is your 2019 BMW M3 ${trim} still available?`;
  await expect(dialog.getByLabel('Your message')).toHaveValue(hello);
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await expect(buyer).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  await expect(buyer.getByText(hello).first()).toBeVisible();
  await buyer.context().close();

  // --- The seller finds it in their messages, and their car in Your listings.
  await page.goto('/messages');
  await expect(page.getByText(hello).first()).toBeVisible();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Your listings' }).click();
  await expect(page.getByRole('heading', { name: 'Your listings', level: 1 })).toBeVisible();
  const mine = page.getByRole('link', { name: new RegExp(trim) });
  await expect(mine).toContainText('Active');
  await expect(mine).toContainText('$34,500');
  // On their own car's page the seller manages it; they don't write to themselves.
  await page.goto(listingPath);
  await expect(page.getByRole('button', { name: 'Message seller' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Manage your listing' }).click();
  await expect(page).toHaveURL(new RegExp(`/account/listings/${listingId}/edit$`));

  // --- Paused: gone for buyers. Back on sale: there again.
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Paused. Buyers can’t see it until you put it back.')).toBeVisible();
  expect(await visitorSeesCar(browser, listingPath, title)).toBe(false);
  await page.getByRole('button', { name: 'Put back on sale' }).click();
  await expect(page.getByText('Your car is back on sale.')).toBeVisible();
  expect(await visitorSeesCar(browser, listingPath, title)).toBe(true);

  // --- Carza takes the seller's badge back: the car comes off sale. It is still the member's to
  // look after (edit, mark as sold, remove), but not to put back, and nothing offers that.
  const carza = await newPage(browser);
  carza.on('dialog', (dialog) => void dialog.accept());
  await memberSignIn(carza, 'admin@carza.test');
  await carza.goto('/u/demo_owner');
  await carza.getByRole('button', { name: 'Verified', exact: true }).click();
  await expect(carza.getByText('Verified badge removed')).toBeVisible();
  expect(await visitorSeesCar(browser, listingPath, title)).toBe(false);
  await page.reload();
  await expect(page.getByRole('note')).toContainText(
    'Selling a car on Carza is for verified members',
  );
  await expect(page.getByRole('button', { name: 'Put back on sale' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark as sold' })).toBeVisible();
  // Your listings stays in their menu: they have a car there.
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Your listings' })).toBeVisible();
  await page.keyboard.press('Escape');
  // The badge comes back, and so can the car.
  await carza.getByRole('button', { name: 'Give verified badge' }).click();
  await expect(carza.getByText('Verified badge given')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Put back on sale' }).click();
  await expect(page.getByText('Your car is back on sale.')).toBeVisible();

  // --- An edit shows on the car's public page.
  await page.getByLabel('Asking price (USD)').fill('33,900');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.')).toBeVisible();

  // --- Sold: kept as it was, and nothing more can be done to it.
  await page.getByRole('button', { name: 'Mark as sold' }).click();
  await expect(page.getByText('Marked as sold.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Pause|Put back on sale|Remove/ })).toHaveCount(0);
  await page.goto(listingPath);
  await expect(page.getByText('This car has been sold.')).toBeVisible();
  await expect(page.getByText('$33,900').first()).toBeVisible();
  expect(await opensAt(page, photo)).toBe(true);

  // --- Carza can take a member's car off Carza: kept as a record, and gone for everyone else. Its
  // photo no longer opens for anyone.
  await carza.goto(listingPath);
  await carza.getByRole('button', { name: 'Remove listing (Carza admin)' }).click();
  await expect(carza.getByText('Listing removed.')).toBeVisible();
  await expect(carza.getByText('This listing was removed.')).toBeVisible();
  await expect(carza.getByRole('button', { name: /Carza admin/ })).toHaveCount(0);
  expect(await visitorSeesCar(browser, listingPath, title)).toBe(false);
  expect(await opensAt(page, photo)).toBe(false);

  // --- Someone shown in that photo asks for it to be taken down: the copy Carza kept goes too.
  const person = await newPage(browser);
  await person.goto('/image-removal');
  await person.getByLabel('Me', { exact: true }).check();
  await person.getByLabel('Where is it on Carza?').fill(photo);
  const reference = await sendRemovalRequest(person);
  await person.context().close();
  await carza.goto('/account/reports');
  const request = carza.getByRole('listitem').filter({ hasText: reference });
  const look = request.getByRole('button', { name: 'See what goes' });
  await look.click();
  await expect(
    request.getByLabel('Picture of a car for sale · down already, with its car'),
  ).toBeChecked();
  await expect(request.getByRole('checkbox', { name: /^Picture/ })).toHaveCount(1);
  await request.getByRole('button', { name: 'Take down' }).click();
  await expect(carza.getByText('Down for everyone')).toBeVisible();
  await look.click();
  await expect(carza.getByText('Nothing is there. It may be down already.')).toBeVisible();
  await request.getByRole('button', { name: 'It’s down' }).click();
  await expect(carza.getByText('Request closed')).toBeVisible();
  await carza.context().close();
});

test('a car its seller removes takes its photos along', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  await memberSignIn(page, SELLER);
  await page.goto('/account/listings/new');
  await addCar(page, `E2E ${Date.now().toString(36)}`);
  const photo = await addPhoto(page);
  await page.getByRole('button', { name: 'Put on sale' }).click();
  await expect(page.getByText('Your car is on sale.')).toBeVisible();
  expect(await opensAt(page, photo)).toBe(true);

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Listing removed.')).toBeVisible();
  expect(await opensAt(page, photo)).toBe(false);
  await expect(page.getByText('This car has no photos.')).toBeVisible();
});

test('selling is for members with the badge, five cars at a time', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  // --- A member without the badge is not offered it, and is told why if they go there anyway.
  await memberSignIn(page, NO_BADGE);
  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1, name: /for sale/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sell your car' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Saved cars' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Your listings' })).toHaveCount(0);
  await page.goto('/account/listings/new');
  await expect(page.getByRole('note')).toContainText(
    'Selling a car on Carza is for verified members',
  );
  await expect(page.getByRole('button', { name: 'Save and add photos' })).toHaveCount(0);

  // --- A member with the badge and five cars or more listed is told to make room first.
  const full = await newPage(browser);
  await memberSignIn(full, FULL);
  await full.goto('/account/listings/new');
  await expect(full.getByRole('note')).toContainText('You have 5 cars listed');
  await expect(full.getByRole('button', { name: 'Save and add photos' })).toHaveCount(0);
  await full.context().close();
});

test('“Sell your car” is a member’s: a business’s login doesn’t offer it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');

  // This dealership's owner has the badge: signed in as a member they could sell their own car.
  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill('lakeside-owner@carza.test');
  await page.getByLabel('Password', { exact: true }).fill('password1234');
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  // The login's Marketplace tab is for seeing the cars.
  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1, name: /for sale/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sell your car' })).toHaveCount(0);
});
