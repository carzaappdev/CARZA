import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { shopDashboardTitle } from '@carza/shared';
import {
  PASSWORD,
  asVisitor,
  businessLogIn,
  confirmationPath,
  decide,
  expectTabs,
  memberSignIn,
  openBusinessLogin,
  openShopReview,
  opens,
  signOutFromApplication,
  signOutFromMenu,
  toFeed,
} from './helpers';

// The Service login is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build
// hides every business route and Marketplace → Services, so this spec skips itself there.
//
// It walks the whole path against the real local stack: Create Service Account → confirm the business
// email (read from the local mail catcher) → application pending → Carza asks for more → the shop
// answers → a Carza admin approves → the shop is listed under its services, in its area, and nowhere
// else → Service Login → Service Tools. And at every step before the approval, and after a pause or a
// suspension, the shop is not public.
const ADMIN = 'admin@carza.test';
// Seed shops (supabase/seed.sql): Apex Detailing is approved and sells no cars; Roadside Rescue Towing
// has applied and waits for Carza; Lakeside Toyota Honda is an approved dealer with a service shop.
const APEX = { name: 'Apex Detailing', slug: 'apex-detailing' };
const RESCUE = { name: 'Roadside Rescue Towing', slug: 'roadside-rescue-towing' };

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser.
const photo = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
});
/** A real clip (64 KB), long enough at 90 seconds to still be playing while a test looks at it. */
const CLIP = fileURLToPath(new URL('./fixtures/ninety-seconds.webm', import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Skips in the launch build, where there is no Service login and no Services section. */
async function fullAppOnly(page: Page) {
  const front = await page.request.get('/service-shop/login');
  test.skip(front.status() === 404, 'The Service login is switched off in the launch build.');
}

const serviceLogIn = (page: Page, email: string) => businessLogIn(page, '/service-shop', email);

const results = (page: Page) => page.getByRole('main').getByRole('listitem');

test('the service front door is on the welcome screen, and nowhere in consumer navigation', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await fullAppOnly(page);

  // Signed out: the first welcome screen's Business login opens Service Login.
  await openBusinessLogin(page, 'Service', 'team@shop.test');
  await expect(page).toHaveURL(/\/service-shop\/login$/);
  const tabs = page.getByRole('navigation', { name: 'Service access' });
  await expect(tabs.getByRole('link')).toHaveText(['Log In', 'Create Service Account']);
  await expect(tabs.getByRole('link', { name: 'Log In' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'Create Service Account' }).click();
  await expect(page).toHaveURL(/\/service-shop\/join$/);
  await expect(page.getByRole('heading', { name: 'List your shop.' })).toBeVisible();
  await tabs.getByRole('link', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: /Your shop/ })).toBeVisible();

  // Wrong credentials: one neutral answer, whether or not the address has an account.
  for (const email of ['nobody-here@carza.test', ADMIN]) {
    await page.getByLabel('Business email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password-1');
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page.locator('form').getByRole('alert')).toHaveText(
      'That email and password don’t match.',
    );
  }

  // Neither tab spills sideways on the narrowest phones.
  for (const path of ['/service-shop/login', '/service-shop/join']) {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(path);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `${path} at 320px`,
    ).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // A signed-in member (not in any business) sees no service entry in the tabs, the header, their
  // menu or Marketplace → Services itself.
  await memberSignIn(page, 'buyer3@carza.test');
  await expect(page.getByRole('navigation', { name: 'Main' }).last().getByRole('link')).toHaveCount(
    5,
  );
  await expect(page.getByRole('link', { name: /service login|service account/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: /service|shop/i })).toHaveCount(0);
  await page.keyboard.press('Escape');
  for (const path of [
    '/parts/services',
    '/parts/services/detailing',
    `/parts/services/shop/${APEX.slug}`,
  ]) {
    await page.goto(path);
    await expect(page.locator('a[href^="/service-shop"]'), path).toHaveCount(0);
  }
  // And a member who goes looking is offered the application, never the tools.
  await page.goto('/service-shop');
  await expect(page).toHaveURL(/\/service-shop\/join$/);
});

test('Services shows each service with its own picture and, under them, the shops Carza features', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);

  const main = page.getByRole('main');
  const services = main.locator('a[href^="/parts/services/"]:not([href*="/shop/"])');
  const shops = main.getByRole('region', { name: /^Featured/ });
  const listed = shops.getByRole('listitem');
  /** The ZIP code last picked on this phone: where "near" is for a visitor. */
  const pick = (zip: string) =>
    context.addCookies([{ name: 'carza_zip', value: zip, url: baseURL ?? '' }]);

  // --- The six services, two to a row, each with a picture of its own for the light page and another for
  // the dark one.
  await page.goto('/parts/services');
  await expect(services).toHaveText([
    'Auto Repair',
    'Body & Paint',
    'Auto Detailing',
    'Tires & Wheels',
    'Tint & Wraps',
    'Towing & Roadside',
  ]);
  const seen: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const pictures = services.locator('img:visible');
    await expect(pictures).toHaveCount(6);
    for (const picture of await pictures.all()) {
      // What the file holds, not only that there is a place for it.
      await expect(picture).toHaveJSProperty('naturalWidth', 280);
      seen.push((await picture.getAttribute('src')) ?? '');
    }
  }
  expect(new Set(seen).size).toBe(12);
  // In dark mode the page is pure black: the pictures' own grey would not show on the app's near-black.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.emulateMedia({ colorScheme: 'light' });

  // Every name is on one line, and the narrowest phones have room for all of it.
  const phone = page.viewportSize();
  for (const width of [phone?.width ?? 390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const tiles = await services.evaluateAll((all) =>
      all.map((tile) => {
        const frame = tile.getBoundingClientRect();
        return { x: Math.round(frame.x), height: frame.height };
      }),
    );
    expect(new Set(tiles.map((tile) => tile.x)).size, `${width}: two columns`).toBe(2);
    for (const tile of tiles) expect(tile.height, `${width}: a tile to tap`).toBeGreaterThan(100);
    for (const name of await services.locator('span').all())
      expect(
        await name.evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          return words.getClientRects().length;
        }),
        `${width}: ${await name.textContent()} is on one line`,
      ).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
  if (phone) await page.setViewportSize(phone);

  // --- Under them, to a visitor Carza knows no place for: the shops it lists, and only shops it has
  // approved. No distances: there is nowhere to measure from.
  await expect(shops.getByRole('heading')).toHaveText('Featured shops');
  for (const name of [APEX.name, 'Lakeside Toyota Honda Service'])
    await expect(listed.filter({ hasText: name }), name).toHaveCount(1);
  await expect(listed.filter({ hasText: RESCUE.name })).toHaveCount(0);
  await expect(shops).not.toContainText('away');
  await expect(shops.getByRole('status')).toHaveCount(0);

  // --- Near Austin, where the sample shops are: the nearest first, each with how far away it is.
  await pick('78701');
  await page.reload();
  await expect(shops.getByRole('heading')).toHaveText('Featured near Austin, TX');
  await expect(listed.filter({ hasText: APEX.name })).toContainText(/Austin, TX · \S+ mi away/);
  await expect(listed.filter({ hasText: RESCUE.name })).toHaveCount(0);
  const miles = (await listed.allTextContents()).map((shop) =>
    Number(/· <?([\d,]+) mi away/.exec(shop)?.[1]?.replace(',', '')),
  );
  expect(miles.length).toBeGreaterThanOrEqual(2);
  expect(miles).toEqual([...miles].sort((a, b) => a - b));
  await expect(shops.getByRole('status')).toHaveCount(0);

  // --- Where no shop is within 50 miles: every shop, with a line saying so.
  await pick('84101');
  await page.reload();
  await expect(shops.getByRole('status')).toHaveText(
    'No shops within 50 miles of Salt Lake City, UT yet. Showing shops everywhere.',
  );
  await expect(shops.getByRole('heading')).toHaveText('Featured shops');
  await expect(listed.filter({ hasText: APEX.name })).toHaveCount(1);
  await expect(shops).not.toContainText('away');

  // --- A shop opens its own page, and a service opens its own list.
  await listed.filter({ hasText: APEX.name }).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/parts/services/shop/${APEX.slug}$`));
  await expect(page.getByRole('heading', { name: APEX.name, level: 1 })).toBeVisible();
  await page.goBack();
  await services.filter({ hasText: 'Tint & Wraps' }).click();
  await expect(page).toHaveURL(/\/parts\/services\/tint-wraps$/);
  await expect(page.getByRole('heading', { name: 'Tint & Wraps', level: 1 })).toBeVisible();
});

test('Services finds shops by what is typed, near the place picked on it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  const LAKESIDE = 'Lakeside Toyota Honda Service';
  const main = page.getByRole('main');
  const box = main.getByRole('searchbox', { name: 'Search services or shops' });
  const services = main.locator('a[href^="/parts/services/"]:not([href*="/shop/"])');
  const shops = main.locator('a[href^="/parts/services/shop/"]');
  const found = main.getByRole('status');
  const place = main.getByRole('button', { name: /^Change location/ });

  // --- Nothing asks where the visitor is before they say so; and where the phone won't tell, there is the
  // ZIP code.
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, refused) => {
      document.documentElement.dataset.askedForLocation = '';
      refused?.({ code: 1 } as GeolocationPositionError);
    };
  });
  await page.goto('/parts/services');
  await expect(place).toHaveAccessibleName('Change location, Near me');
  await expect(page.locator('html[data-asked-for-location]')).toHaveCount(0);
  await place.click();
  await main.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('Enter a ZIP code instead.')).toBeVisible();
  await expect(main.getByRole('textbox', { name: 'ZIP code' })).toBeVisible();
  await place.click();

  // --- Enter on an empty box, or on spaces, searches for nothing.
  await box.fill('   ');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect(services).toHaveCount(6);
  await expect(page).toHaveURL(/\/parts\/services$/);

  // --- What is typed and not searched for yet is still there on the way back from a service.
  await box.fill('win');
  await services.filter({ hasText: 'Auto Repair' }).click();
  await expect(page.getByRole('heading', { name: 'Auto Repair', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(box).toHaveValue('win');
  await expect(services).toHaveCount(6);

  // --- Words for a service find the shops that do it, in the services' place, and nothing else.
  await box.fill('  oil change ');
  await box.press('Enter');
  await expect(found).toHaveText('1 shop for “oil change”');
  await expect(page).toHaveURL(/\/parts\/services\?q=oil\+change$/);
  await expect(shops).toHaveCount(1);
  await expect(shops).toContainText(LAKESIDE);
  await expect(services).toHaveCount(0);
  await expect(main.getByRole('region', { name: /^Featured/ })).toHaveCount(0);

  // --- A shop by its name, however it is spaced.
  await box.fill('apexdetailing');
  await main.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(found).toHaveText('1 shop for “apexdetailing”');
  await expect(shops).toContainText(APEX.name);

  // --- The × empties the box, brings the services back and leaves the box ready to type in.
  await main.getByRole('button', { name: 'Clear search' }).click();
  await expect(services).toHaveCount(6);
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(main.getByRole('button', { name: 'Clear search' })).toBeHidden();
  // So does Escape. Back shows the search again, words and all.
  await page.goBack();
  await expect(box).toHaveValue('apexdetailing');
  await expect(found).toHaveText('1 shop for “apexdetailing”');
  await box.press('Escape');
  await expect(services).toHaveCount(6);
  await expect(box).toBeFocused();

  // --- A place picked here stays through a search, a cleared box and the services' own lists.
  await place.click();
  const zip = main.getByRole('textbox', { name: 'ZIP code' });
  await zip.fill('78701');
  await zip.press('Enter');
  await expect(place).toHaveAccessibleName('Change location, Austin, TX');
  await box.fill('ceramic coating');
  await box.press('Enter');
  await expect(found).toHaveText('1 shop for “ceramic coating”');
  await expect(shops).toContainText(/Apex Detailing.*mi away/s);
  await expect(page).toHaveURL(/zip=78701&q=ceramic\+coating$/);
  await expect(main.getByRole('link', { name: '50 mi' })).toHaveAttribute('aria-current', 'true');
  await box.press('Escape');
  await expect(services.first()).toHaveAttribute('href', '/parts/services/mechanics?zip=78701');
  // And back from one of those lists.
  await services.first().click();
  await expect(main.getByRole('link', { name: 'Services', exact: true })).toHaveAttribute(
    'href',
    '/parts/services?zip=78701',
  );
  await page.goBack();

  // --- Where nothing near matches, shops everywhere, and it says so. The words stay when the place
  // changes.
  await box.fill('window tint');
  await box.press('Enter');
  await expect(found).toHaveText('1 shop for “window tint”');
  await place.click();
  await zip.fill('84101');
  await zip.press('Enter');
  await expect(found).toHaveText(
    '1 shop for “window tint”, none within 50 miles of Salt Lake City, UT. Showing shops everywhere.',
  );
  await expect(box).toHaveValue('window tint');
  await expect(shops).toContainText(APEX.name);
  await expect(shops).not.toContainText('away');
  await expect(main.getByRole('link', { name: 'Nationwide' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  // A ZIP code Carza doesn't know: it says so.
  await place.click();
  await zip.fill('00001');
  await zip.press('Enter');
  await expect(main.getByText('We don’t recognize the ZIP code 00001')).toBeVisible();
  await page.goBack();
  // A distance the visitor picks is kept to.
  await main.getByRole('link', { name: '100 mi' }).click();
  await expect(found).toContainText('No match within 100 miles of Salt Lake City, UT');

  // --- Nothing at all: it says so, and shows no shop that doesn't match. A shop still waiting for Carza
  // is not found either, by its name or by what it does.
  for (const words of ['upholstery', RESCUE.name, 'lockout']) {
    await box.fill(words);
    await box.press('Enter');
    await expect(found).toContainText(`No shops for “${words}”`);
    await expect(shops).toHaveCount(0);
  }
});

test('Services searches with Enter before the page’s own code has arrived', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  await page.route(/\/_next\/static\/.+\.js(\?|$)/, (route) => route.abort());
  await page.goto('/parts/services?zip=78701');
  await page.getByRole('searchbox').fill('window tint');
  await page.getByRole('searchbox').press('Enter');
  await expect(page).toHaveURL(/\/parts\/services\?q=window\+tint&zip=78701$/);
  await expect(page.getByRole('main').getByRole('status')).toHaveText('1 shop for “window tint”');
});

test('Services keeps what is typed before the page’s own code has arrived', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/\/_next\/static\/.+\.js(\?|$)/, async (route) => {
    await arrived;
    await route.continue();
  });
  await page.goto('/parts/services', { waitUntil: 'commit' });
  const box = page.getByRole('searchbox');
  await box.fill('brakes');
  arrive();
  // React marks what it has taken over.
  await expect
    .poll(() => box.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__react'))))
    .toBe(true);
  await page.waitForLoadState('networkidle');
  await expect(box).toHaveValue('brakes');
  await box.press('Enter');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('1 shop for “brakes”');
});

test('a shop applies, Carza approves it, and only then is it listed under its services and area', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.setTimeout(240_000); // an email round trip, two reviews, four sign-ins

  const tag = Date.now().toString(36);
  const email = `shop-${tag}@carza.test`;
  const name = `Bright Side Detailing ${tag}`;
  const slug = `bright-side-detailing-${tag}`;
  const legalName = `Bright Side Auto Care ${tag} LLC`;
  const street = `${tag} Mockingbird Ln`;

  /** Whether the public finds the shop in a Services search, and can open its page. */
  const publicly = () =>
    asVisitor(browser, baseURL, async (visitor) => {
      await visitor.goto('/parts/services/detailing?zip=78701');
      await expect(
        visitor.getByRole('heading', { name: 'Auto Detailing', level: 1 }),
      ).toBeVisible();
      const listed = (await results(visitor).filter({ hasText: name }).count()) > 0;
      const opened = await opens(visitor, `/parts/services/shop/${slug}`, name);
      return { listed, opened };
    });

  // --- Create Service Account: nothing is accepted until every starred field is right.
  await page.goto('/service-shop/join');
  const submit = page.getByRole('button', { name: 'Create Account & Request Approval' });
  await submit.click();
  await expect(page.getByText('Enter the legal name of your business.')).toBeVisible();
  await expect(page.getByText('Choose the state your business is registered in.')).toBeVisible();
  await expect(page.getByText('Enter your business’s street address.')).toBeVisible();
  await expect(page.getByText('Choose at least one service.')).toBeVisible();
  await expect(
    page.getByText('Confirm you are authorized to apply for this business.'),
  ).toBeVisible();

  await page.getByLabel('Legal business name *').fill(legalName);
  await page.getByLabel('State of registration *').selectOption('TX');
  await page.getByLabel('Business address *').fill(street);
  await page.getByLabel('ZIP code *').fill('78701');
  await page.getByLabel('Shop name').fill(name);
  await page.getByRole('checkbox', { name: /Detailing/ }).check();
  await page.getByRole('checkbox', { name: /Tint & Wraps/ }).check();
  await page
    .getByLabel('About your shop')
    .fill('Paint correction and ceramic coating, at your door.');
  await page.getByLabel('Phone members can call *').fill('(512) 555-0177');
  await page.getByLabel('Full name *').fill('Sam Bright');
  await page.getByLabel('Job title *').fill('Owner');
  await page.getByLabel('Business email *').fill(email);
  await page.getByLabel('Password *', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password *').fill(PASSWORD);
  await page.getByRole('checkbox', { name: /I am authorized/ }).check();
  await page.getByRole('checkbox', { name: /I understand CARZA will review/ }).check();
  // A mobile service: "Show my street address" stays off.
  await expect(page.getByRole('checkbox', { name: /Show my street address/ })).not.toBeChecked();
  // A malformed website is refused; none at all is fine.
  await page.getByLabel('Website').fill('bright side dot com');
  await submit.click();
  await expect(page.getByText('Enter the full address, starting with https://')).toBeVisible();
  await page.getByLabel('Website').fill('');
  await submit.click();

  // --- The account exists but is not signed in, and nothing has gone to Carza yet.
  await expect(page.getByRole('heading', { name: 'Confirm your business email' })).toBeVisible();
  await page.goto('/service-shop');
  await expect(page).toHaveURL(/\/service-shop\/login\?next=%2Fservice-shop$/);

  // --- Confirming the email submits the saved application. No Service Tools, and nothing public.
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(page.getByText('Only after approval')).toBeVisible();
  await expect(page.getByText('Auto Detailing, Tint & Wraps')).toBeVisible();
  await expect(page.getByText('Austin, TX only')).toBeVisible();
  await page.goto('/service-shop');
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await page.goto('/service-shop?welcome=1');
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  // The applicant can look at their own listing, and is told nobody else can.
  await page.goto(`/parts/services/shop/${slug}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText('Only your team can see this page.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Message shop' })).toHaveCount(0);
  // Even to them it is not in the search: that only ever lists approved shops.
  await page.goto('/parts/services/detailing?zip=78701');
  await expect(results(page).filter({ hasText: APEX.name })).toHaveCount(1);
  await expect(results(page).filter({ hasText: name })).toHaveCount(0);
  expect(await publicly()).toEqual({ listed: false, opened: false });
  await page.goto('/service-shop/application');
  await signOutFromApplication(page);
  // The business doors are behind the welcome screen's START, under Sign in.
  await page.getByRole('button', { name: 'Tap to START' }).click();
  await expect(page.getByRole('button', { name: 'Business Login', exact: true })).toBeVisible();

  // --- Carza's admin reviews it: the applicant never could have. First, a question.
  await memberSignIn(page, ADMIN);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Shop applications' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  // What the business told Carza about itself is here for the reviewer.
  const business = page.getByRole('region', { name: 'Business' });
  await expect(business).toContainText(legalName);
  await expect(business).toContainText(street);
  await expect(business).toContainText(email);
  await expect(page.getByText('Email confirmed')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Listing' })).toContainText(
    'Not shown: city and state only',
  );
  // A decision needs its reason.
  await page.getByRole('button', { name: 'Request information', exact: true }).click();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Say why, so the shop knows what to do next.')).toBeVisible();
  await page.getByLabel(/^Message to the shop/).fill('Which window films do you install?');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('More information needed').first()).toBeVisible();
  expect(await publicly()).toEqual({ listed: false, opened: false });
  await page.goto('/');
  await signOutFromMenu(page);

  // --- The shop reads Carza's message, answers, and sends the application back.
  await serviceLogIn(page, email);
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'CARZA needs more information' })).toBeVisible();
  await expect(page.getByText('Which window films do you install?')).toBeVisible();
  await page.getByRole('link', { name: 'Update and send back' }).click();
  await expect(page.getByLabel('Legal business name *')).toHaveValue(legalName);
  await expect(page.getByLabel('Business address *')).toHaveValue(street);
  await expect(page.getByRole('checkbox', { name: /Detailing/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Auto Repair/ })).not.toBeChecked();
  await page
    .getByLabel('About your shop')
    .fill('Paint correction, ceramic coating and XPEL window film, at your door.');
  for (const box of [/I am authorized/, /I understand CARZA will review/])
    await page.getByRole('checkbox', { name: box }).check();
  await page.getByLabel('Note for CARZA').fill('We install XPEL films only.');
  await page.getByRole('button', { name: 'Send Back to CARZA' }).click();
  // Back on the application that was corrected (someone with several businesses lands on this one).
  await expect(page).toHaveURL(/\/service-shop\/application\?d=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await signOutFromApplication(page);

  // --- Carza approves.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, name);
  await expect(page.getByText('We install XPEL films only.').first()).toBeVisible();
  await decide(page, 'Approve', 'Approve shop');
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Service shop approved by Carza')).toBeVisible();

  // --- Listed: under its own services, in its own area, and nowhere else.
  await asVisitor(browser, baseURL, async (visitor) => {
    for (const service of ['detailing', 'tint-wraps']) {
      await visitor.goto(`/parts/services/${service}?zip=78701`);
      await expect(results(visitor).filter({ hasText: name }), service).toHaveCount(1);
    }
    // Not under a service it doesn't offer.
    await visitor.goto('/parts/services/mechanics?zip=78701');
    await expect(visitor.getByRole('heading', { name: 'Auto Repair', level: 1 })).toBeVisible();
    await expect(results(visitor).filter({ hasText: name })).toHaveCount(0);
    // Not in a city it isn't in, however wide the search.
    await visitor.goto('/parts/services/detailing?zip=75201&r=100');
    await expect(
      visitor.getByRole('heading', { name: 'No shops within 100 miles of Dallas, TX' }),
    ).toBeVisible();

    // Its page: what members may see, and none of what the business told Carza in confidence.
    await visitor.goto('/parts/services/detailing?zip=78701');
    const card = results(visitor).filter({ hasText: name });
    await expect(card).toContainText('Verified');
    await expect(card).toContainText('Austin, TX');
    await card.getByRole('link').click();
    await expect(visitor).toHaveURL(new RegExp(`/parts/services/shop/${slug}$`));
    await expect(visitor.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(visitor.getByText('Verified shop')).toBeVisible();
    await expect(visitor.getByText('XPEL window film')).toBeVisible();
    await expect(visitor.getByRole('link', { name: '(512) 555-0177' })).toBeVisible();
    const html = await visitor.content();
    for (const secret of [legalName, street, email, 'Sam Bright'])
      expect(html, `the public page must not carry "${secret}"`).not.toContain(secret);
    // A visitor is asked to sign in before writing to the shop.
    await expect(visitor.getByRole('link', { name: 'Message shop' })).toHaveAttribute(
      'href',
      `/sign-in?next=${encodeURIComponent(`/parts/services/shop/${slug}`)}`,
    );
  });
  await page.goto('/');
  await signOutFromMenu(page);

  // --- Service Login → Welcome [shop] → the shop's own dashboard, named for the company, with the
  // shop's own three tabs.
  await serviceLogIn(page, email);
  await expect(page).toHaveURL(/\/dealer\/welcome\?d=/);
  await expect(page.getByText('Service experience')).toBeVisible();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  // The dashboard is named for the company, by the app's own rule: this run's name may end in an s.
  const dashboard = shopDashboardTitle(name);
  await expect(page.getByRole('heading', { name: dashboard, level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(`^${dashboard}`));
  const workspace = new URL(page.url()).pathname;
  await expectTabs(page, ['Service Tools', 'Marketplace', 'Community']);
  // A shop has no Dealer Tools: their screens send it back to its own dashboard.
  for (const tool of ['inventory', 'leads', 'test-drives', 'performance', 'activity']) {
    await page.goto(`${workspace}/${tool}`);
    await expect(page, tool).toHaveURL(new RegExp(`${workspace}$`));
  }
  await expect(page.getByRole('link', { name: /Manage Inventory|Leads & Messages/ })).toHaveCount(
    0,
  );

  // --- The owner fills in opening hours, then pauses and restores the listing.
  await expect(page.getByText('Your listing has no opening hours yet.')).toBeVisible();
  await page.getByRole('link', { name: /Service Listing/ }).click();
  await expect(page.getByRole('heading', { name: 'Live in Services' })).toBeVisible();
  await expect(page.getByLabel('Shop name')).toHaveAttribute('readonly', '');
  await page.getByRole('checkbox', { name: 'Monday' }).check();
  await page.getByRole('checkbox', { name: 'Saturday' }).check();
  await page.getByRole('button', { name: 'Save Listing' }).click();
  await expect(page.getByText('Saved. Your listing is up to date.')).toBeVisible();
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/services/shop/${slug}`);
    const hours = visitor.getByRole('region', { name: /Open now|Closed/ });
    await expect(hours).toContainText('Monday');
    await expect(hours).toContainText('9:00 AM – 6:00 PM');
  });

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Pause Listing' }).click();
  await expect(page.getByRole('heading', { name: 'Paused', exact: true })).toBeVisible();
  expect(await publicly()).toEqual({ listed: false, opened: false });
  await page.getByRole('button', { name: 'Put Listing Back' }).click();
  await expect(page.getByRole('heading', { name: 'Live in Services' })).toBeVisible();
  expect(await publicly()).toEqual({ listed: true, opened: true });
  // Exit: back to the members' app and its five tabs, still signed in. (A new account's first visit to
  // the feed starts with the members' setup.)
  await page.getByRole('button', { name: 'Exit Service Tools' }).click();
  await toFeed(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(5);
  await signOutFromMenu(page);

  // --- Carza suspends the shop: gone from Services at once, and its tools close.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, name, 'approved');
  await decide(page, 'Suspend', 'Suspend shop', 'Reported for work that was never done.');
  await expect(page.getByText('Suspended', { exact: true }).first()).toBeVisible();
  expect(await publicly()).toEqual({ listed: false, opened: false });
  await page.goto('/');
  await signOutFromMenu(page);
  await serviceLogIn(page, email);
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Shop suspended' })).toBeVisible();
  await expect(page.getByText('Reported for work that was never done.')).toBeVisible();
  await page.goto(workspace);
  await expect(page).toHaveURL(/\/service-shop\/application$/);
});

test('a shop that is waiting, or that Carza declines, is never public', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow();

  // The seed's Roadside Rescue Towing has applied and waits for Carza.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto('/parts/services/towing?zip=78745');
    await expect(
      visitor.getByRole('heading', { name: 'Towing & Roadside', level: 1 }),
    ).toBeVisible();
    await expect(results(visitor).filter({ hasText: RESCUE.name })).toHaveCount(0);
    expect(await opens(visitor, `/parts/services/shop/${RESCUE.slug}`, RESCUE.name)).toBe(false);
    // The page is there for a shop that is listed, so the check above means something.
    expect(await opens(visitor, `/parts/services/shop/${APEX.slug}`, APEX.name)).toBe(true);
  });
  // A signed-in member is no nearer to it than a visitor.
  await memberSignIn(page, 'buyer2@carza.test');
  expect(await opens(page, `/parts/services/shop/${RESCUE.slug}`, RESCUE.name)).toBe(false);

  // A member applies with the account they already have, and Carza declines.
  const tag = Date.now().toString(36);
  const name = `Quick Fix Garage ${tag}`;
  const slug = `quick-fix-garage-${tag}`;
  await page.goto('/service-shop/join');
  await expect(page.getByText('You’re signed in as')).toBeVisible();
  await page.getByLabel('Legal business name *').fill(`${name} LLC`);
  await page.getByLabel('State of registration *').selectOption('TX');
  await page.getByLabel('Business address *').fill('12 Burnet Rd');
  await page.getByLabel('ZIP code *').fill('78704');
  await page.getByLabel('Shop name').fill(name);
  await page.getByRole('checkbox', { name: /Auto Repair/ }).check();
  await page.getByRole('checkbox', { name: /Show my street address/ }).check();
  await page.getByLabel('Phone members can call *').fill('512-555-0102');
  await page.getByLabel('Full name *').fill('Dana Whitfield');
  await page.getByLabel('Job title *').fill('Owner');
  await page.getByRole('checkbox', { name: /I am authorized/ }).check();
  await page.getByRole('checkbox', { name: /I understand CARZA will review/ }).check();
  await page.getByRole('button', { name: 'Request Approval' }).click();
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(page.getByText('Your street address')).toBeVisible();
  // One open application at a time: the form sends them back to the one they have.
  await page.goto('/service-shop/join');
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await page.goto('/');
  await signOutFromMenu(page);

  await memberSignIn(page, ADMIN);
  await openShopReview(page, name);
  await decide(page, 'Decline', 'Decline application', 'We could not confirm this business.');
  await expect(page.getByText('Declined', { exact: true }).first()).toBeVisible();
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto('/parts/services/mechanics?zip=78704');
    await expect(visitor.getByRole('heading', { name: 'Auto Repair', level: 1 })).toBeVisible();
    await expect(results(visitor).filter({ hasText: name })).toHaveCount(0);
    expect(await opens(visitor, `/parts/services/shop/${slug}`, name)).toBe(false);
  });
  await page.goto('/');
  await signOutFromMenu(page);

  // The applicant is told, gets no tools, and may apply again.
  await serviceLogIn(page, 'buyer2@carza.test');
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application declined' })).toBeVisible();
  await expect(page.getByText('We could not confirm this business.')).toBeVisible();
  await page.getByRole('link', { name: 'start a new application' }).click();
  await expect(page).toHaveURL(/\/service-shop\/join$/);
  await expect(page.getByLabel('Legal business name *')).toBeVisible();
});

test('a member messages a shop, and its team answers from one inbox', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow();

  const tag = Date.now().toString(36);
  const question = `Do you tint a Tacoma? (${tag})`;
  const answer = `We do, most days of the week. (${tag})`;

  // --- A member finds the shop in Services and writes to it.
  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/parts/services/tint-wraps?zip=78701');
  await results(page).filter({ hasText: APEX.name }).getByRole('link').click();
  await expect(page.getByText('Verified shop')).toBeVisible();
  await page.getByRole('button', { name: 'Message shop' }).click();
  await page.getByLabel('Your message').fill(question);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  await expect(page.getByText(question)).toBeVisible();
  await expect(page.getByText(`Your conversation with the team at ${APEX.name}`)).toBeVisible();
  const thread = new URL(page.url()).pathname;
  // It is in their inbox under the shop's name, apart from people and dealers.
  await page.goto('/messages');
  await expect(
    page
      .getByRole('region', { name: 'Service shops' })
      .getByRole('link', { name: /Apex Detailing/ }),
  ).toBeVisible();
  // Writing again from the listing continues the same thread.
  await page.goto(`/parts/services/shop/${APEX.slug}`);
  await page.getByRole('button', { name: 'Message shop' }).click();
  await page.getByLabel('Your message').fill(`And a windshield strip? (${tag})`);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(new RegExp(`${thread}$`));

  // --- Nobody else can open it: not another member, not a visitor.
  await asVisitor(browser, baseURL, async (other) => {
    await memberSignIn(other, 'buyer3@carza.test');
    await other.goto(thread);
    await expect(other.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(other.getByText(question)).toHaveCount(0);
  });

  // --- The shop's staff answer from the shop's inbox.
  await asVisitor(browser, baseURL, async (staff) => {
    await serviceLogIn(staff, 'apex-staff@carza.test');
    await expect(staff.getByRole('heading', { name: 'Apex Detailing’s Dashboard' })).toBeVisible({
      timeout: 20_000,
    });
    await staff.getByRole('link', { name: /^Messages/ }).click();
    await expect(staff.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible();
    const row = staff.getByRole('main').getByRole('listitem').filter({ hasText: 'Not answered' });
    await expect(row.first()).toBeVisible();
    await row.first().getByRole('link').click();
    await expect(staff.getByText(question)).toBeVisible();
    await staff.getByLabel('Message', { exact: true }).fill(answer);
    await staff.getByRole('button', { name: 'Send' }).click();
    await expect(staff.getByText(answer)).toBeVisible();
    // Staff see the listing but can't change it, and have no Team or Settings.
    const workspace = new URL(staff.url()).pathname.replace(/\/service\/messages\/.*$/, '');
    await staff.goto(`${workspace}/service`);
    await expect(
      staff.getByText('Only the shop’s owner and admins can change the listing.'),
    ).toBeVisible();
    await expect(staff.getByRole('button', { name: /Pause Listing|Save Listing/ })).toHaveCount(0);
    for (const admins of ['team', 'settings']) {
      await staff.goto(`${workspace}/${admins}`);
      await expect(staff.getByRole('heading', { name: 'Page not found' }), admins).toBeVisible();
    }
    // Their own shop's listing has no Message button for them.
    await staff.goto(`/parts/services/shop/${APEX.slug}`);
    await expect(staff.getByText('This is your shop’s listing.')).toBeVisible();
    await expect(staff.getByRole('button', { name: 'Message shop' })).toHaveCount(0);
  });

  // --- The member reads the answer, under the shop's name.
  await page.goto(thread);
  await expect(page.getByText(answer)).toBeVisible();
});

test('a dealership that also runs a shop keeps its car leads and its shop’s messages apart', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow();

  const tag = Date.now().toString(36);
  const question = `Can you align a lifted 4Runner? (${tag})`;

  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/parts/services/mechanics?zip=78701');
  await results(page)
    .filter({ hasText: 'Lakeside Toyota Honda Service' })
    .getByRole('link')
    .click();
  // A storefront shows its street address.
  await expect(page.getByText('4100 Lakeside Blvd')).toBeVisible();
  await page.getByRole('button', { name: 'Message shop' }).click();
  await page.getByLabel('Your message').fill(question);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);

  await asVisitor(browser, baseURL, async (staff) => {
    await staff.goto('/dealer/login');
    await staff.getByLabel('Business email').fill('lakeside-staff@carza.test');
    await staff.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await staff.getByRole('button', { name: 'Log In' }).click();
    // Still a dealership first: the Dealer Dashboard, with the shop's tools added.
    await expect(staff.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
      timeout: 20_000,
    });
    await expectTabs(staff, ['Dealer Tools', 'Marketplace', 'Community']);
    await expect(staff.getByRole('heading', { name: 'Service Tools' })).toBeVisible();
    const workspace = new URL(staff.url()).pathname;
    // The question is in the shop's messages...
    await staff.goto(`${workspace}/service/messages`);
    await staff.getByRole('main').getByRole('listitem').first().getByRole('link').click();
    await expect(staff.getByText(question)).toBeVisible();
    // ...and not among the car leads.
    await staff.goto(`${workspace}/leads`);
    await expect(staff.getByRole('heading', { name: 'Leads & Messages' })).toBeVisible();
    const leads = staff.getByRole('main').getByRole('listitem');
    for (const lead of await leads.all()) await expect(lead).not.toContainText('no longer listed');
  });
});

test('a member reports a shop, and Carza’s admin finds it with the way to act on it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);

  await memberSignIn(page, 'buyer3@carza.test');
  await page.goto(`/parts/services/shop/${APEX.slug}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Report shop' }).click();
  await page.getByRole('radio', { name: 'False or misleading' }).check();
  // Reporting a shop offers no "Block": the other side is a business, not a member.
  await expect(page.getByRole('heading', { name: 'Report this shop' })).toBeVisible();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  await signOutFromMenu(page);

  await memberSignIn(page, ADMIN);
  await page.goto('/account/reports');
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: APEX.name });
  await expect(card).toContainText(/service_shop/i);
  await expect(card).toContainText('False or misleading');
  // A shop isn't deleted from the queue: its review page is where Carza suspends it.
  await expect(card.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/account\/shop-applications\/service\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: APEX.name, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible();
});

test('a shop’s owner runs its team and its own details without ever seeing Dealer Tools', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow();

  await serviceLogIn(page, 'apex-owner@carza.test');
  await expect(page.getByRole('heading', { name: 'Apex Detailing’s Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  // The company's name is the title: under it, only the role (shown, never chosen).
  await expect(page.getByText('Apex Detailing · Owner')).toHaveCount(0);
  await expect(page.getByText('Carza / Service Tools')).toBeVisible();
  const workspace = new URL(page.url()).pathname;

  // Settings: the business's own details, said to be private, and the website with its review state.
  await page.getByRole('link', { name: /Business Settings/ }).click();
  await expect(page.getByRole('heading', { name: 'Business Settings', level: 1 })).toBeVisible();
  await expect(
    page.getByText('Members don’t see your business phone, email or address'),
  ).toBeVisible();
  await expect(page.getByLabel('Business name')).toHaveValue(APEX.name);
  await expect(page.getByText('About the dealership')).toHaveCount(0);
  await expect(page.getByText('Opening hours')).toHaveCount(0);
  await expect(page.getByText('Checked by CARZA and shown to members.')).toBeVisible();

  // Team: an invitation that says nothing about Dealer Tools.
  await page.goto(`${workspace}/team`);
  await expect(page.getByRole('heading', { name: 'Team', level: 1 })).toBeVisible();
  await expect(page.getByText('Messages from members.').first()).toBeVisible();
  const invited = `new-hire-${Date.now().toString(36)}@carza.test`;
  await page.getByLabel('Work email').fill(invited);
  await page.getByRole('button', { name: 'Create Invitation' }).click();
  const ready = page.getByRole('status').filter({ hasText: `Invitation ready for ${invited}` });
  await expect(ready).toBeVisible();
  const link = (await ready.locator('code').textContent()) ?? '';
  const path = new URL(link.trim()).pathname;
  await page.goto(path);
  await expect(page.getByRole('heading', { name: `Join ${APEX.name}.` })).toBeVisible();
  await expect(page.getByText('Carza / Team invitation')).toBeVisible();
  await expect(page.getByText(/work in this business’s CARZA tools as/)).toBeVisible();
  await expect(page.getByText('Dealer Tools')).toHaveCount(0);
});

test('a shop builds a portfolio of photos and videos, and members see it on its listing', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow(); // two logins, three uploads (one a video), a visitor
  page.on('dialog', (dialog) => void dialog.accept());

  const listing = `/parts/services/shop/${APEX.slug}`;
  const items = (p: Page) => p.getByRole('main').locator('ul li img[alt^="Apex Detailing, "]');
  const tiles = (p: Page) => p.getByRole('region', { name: 'Portfolio' }).getByRole('button');
  /** What the manager's grid holds, in order: "photo 1", "video 2". */
  const inTools = (p: Page) =>
    items(p).evaluateAll((all) => all.map((img) => img.getAttribute('alt')?.split(', ')[1]));
  /** What the listing's tiles open, in order. */
  const onListing = (p: Page) =>
    tiles(p).evaluateAll((all) => all.map((tile) => tile.getAttribute('aria-label')));

  // --- The owner's Service Tools: the listing's own screen has the portfolio.
  await serviceLogIn(page, 'apex-owner@carza.test');
  await expect(page.getByRole('heading', { name: 'Apex Detailing’s Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('link', { name: /Service Listing/ }).click();
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  // Start from an empty portfolio, whatever an earlier run left.
  for (let left = await items(page).count(); left > 0; left -= 1) {
    await page.getByRole('button', { name: /^Remove (photo|video) 1$/ }).click();
    await expect(items(page)).toHaveCount(left - 1);
  }
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
  await expect(page.getByText('0 of 24.')).toBeVisible();
  // With nothing in it, the listing has no Portfolio section at all.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(listing);
    await expect(visitor.getByRole('heading', { name: APEX.name, level: 1 })).toBeVisible();
    await expect(visitor.getByRole('region', { name: 'Portfolio' })).toHaveCount(0);
  });

  // --- Two photos at once, then a video: its still picture is made here and goes up with it.
  await page.getByLabel('Choose photos to add').setInputFiles([photo('one.png'), photo('two.png')]);
  await expect(items(page)).toHaveCount(2);
  await page.getByLabel('Choose a video to add').setInputFiles(CLIP);
  await expect(page.getByText('Video added to your portfolio.')).toBeVisible({ timeout: 30_000 });
  await expect(items(page)).toHaveCount(3);
  await expect.poll(() => inTools(page)).toEqual(['photo 1', 'photo 2', 'video 3']);
  await expect(page.getByText('3 of 24.')).toBeVisible();

  // --- The order is the shop's: the video moves up one, and stays there.
  await page.getByRole('button', { name: 'Move video 3 earlier' }).click();
  await expect(page.getByText('Portfolio order saved.')).toBeVisible();
  await page.reload();
  await expect.poll(() => inTools(page)).toEqual(['photo 1', 'video 2', 'photo 3']);
  // A portfolio has no cover to choose.
  await expect(page.getByRole('button', { name: /the cover/ })).toHaveCount(0);
  // Something that is not a video is turned away before anything is uploaded.
  await page
    .getByLabel('Choose a video to add')
    .setInputFiles({ name: 'notes.avi', mimeType: 'video/x-msvideo', buffer: Buffer.from('x') });
  await expect(page.getByText(/won’t play here|Use an MP4, MOV or WebM video/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(items(page)).toHaveCount(3);

  // --- A visitor sees it on the listing, in that order, and can open each one.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(listing);
    await expect
      .poll(() => onListing(visitor))
      .toEqual(['Open photo 1 of 3', 'Open video 2 of 3', 'Open photo 3 of 3']);
    // Every tile's picture really loads: a photo itself, and the video's still.
    for (const picture of await tiles(visitor).locator('img').all())
      await expect
        .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
        .toBeGreaterThan(0);
    // Nothing of the video is fetched until it is opened.
    await expect(visitor.locator('video')).toHaveCount(0);

    await tiles(visitor).nth(1).click();
    const viewer = visitor.getByRole('dialog');
    await expect(viewer).toContainText('Apex Detailing · video 2 of 3');
    const video = viewer.locator('video');
    await expect(video).toHaveAttribute(
      'src',
      /\/shop-videos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webm$/,
    );
    await expect(video).toHaveAttribute('poster', /\/shop-photos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\./);
    // The one that was tapped starts by itself: the stored clip plays.
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0))
      .toBe(true);
    // With the video itself in focus the arrow keys are its own (they move through the clip), so the
    // viewer stays where it is.
    await video.focus();
    await video.evaluate((v) =>
      v.addEventListener('keydown', () => v.setAttribute('data-key', 'seen'), { once: true }),
    );
    await visitor.keyboard.press('ArrowRight');
    await expect(video).toHaveAttribute('data-key', 'seen');
    await visitor.waitForTimeout(600);
    await expect(viewer).toContainText('video 2 of 3');
    // On to the next one: the video stops.
    await viewer.getByRole('button', { name: 'Next item' }).click();
    await expect(viewer).toContainText('photo 3 of 3');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    // From anywhere else, the arrow keys turn the pages.
    await visitor.keyboard.press('ArrowLeft');
    await expect(viewer).toContainText('video 2 of 3');
    await visitor.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });
  await page.getByRole('button', { name: 'Exit Service Tools' }).click();
  await toFeed(page);
  await signOutFromMenu(page);

  // --- Staff see the portfolio and can change nothing in it.
  await serviceLogIn(page, 'apex-staff@carza.test');
  await expect(page.getByRole('heading', { name: 'Apex Detailing’s Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  const workspace = new URL(page.url()).pathname;
  await page.goto(`${workspace}/service`);
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(items(page)).toHaveCount(3);
  await expect(page.getByLabel(/Choose (photos|a video) to add/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Remove|Move) (photo|video)/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Exit Service Tools' }).click();
  await toFeed(page);
  await signOutFromMenu(page);

  // --- The owner takes everything out again: the listing's Portfolio section goes with the last one.
  await serviceLogIn(page, 'apex-owner@carza.test');
  await expect(page.getByRole('heading', { name: 'Apex Detailing’s Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  await page.goto(`${workspace}/service`);
  await page.getByRole('button', { name: 'Remove video 2' }).click();
  await expect.poll(() => inTools(page)).toEqual(['photo 1', 'photo 2']);
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(listing);
    await expect.poll(() => onListing(visitor)).toEqual(['Open photo 1 of 2', 'Open photo 2 of 2']);
  });
  for (const left of [1, 0]) {
    await page.getByRole('button', { name: 'Remove photo 1' }).click();
    await expect(items(page)).toHaveCount(left);
  }
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(listing);
    await expect(visitor.getByRole('heading', { name: APEX.name, level: 1 })).toBeVisible();
    await expect(visitor.getByRole('region', { name: 'Portfolio' })).toHaveCount(0);
  });
});
