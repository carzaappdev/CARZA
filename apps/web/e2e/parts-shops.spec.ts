import { expect, test, type Locator, type Page } from '@playwright/test';
import { shopDashboardTitle } from '@carza/shared';
import {
  PASSWORD,
  asVisitor,
  businessLogIn,
  confirmationPath,
  decide,
  expectTabs,
  memberSignIn,
  openShopReview,
  opens,
  signOutFromApplication,
  signOutFromMenu,
  toFeed,
} from './helpers';

// The Parts login is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build
// hides every business route and Marketplace → Parts, so this spec skips itself there.
//
// It walks the whole path against the real local stack: Create Parts Account → confirm the business
// email (read from the local mail catcher) → application pending → Carza asks for more → the business
// answers → a Carza admin approves → Parts Login → Parts Tools → the shop puts its own price on a
// catalog part, with a link to that part on its own website → members see the price and the way to
// the seller's site. Carza sells none of it: there is no cart and no checkout anywhere. And at every step
// before the approval, and after a pause or a suspension, neither the shop's page nor its prices are
// public.
const ADMIN = 'admin@carza.test';
// Seed shops (supabase/seed.sql): Torque House Performance is approved, sells no cars, and has priced
// eight catalog parts; Gearbox Garage Supply has applied and waits for Carza.
const TORQUE = {
  name: 'Torque House Performance',
  slug: 'torque-house-performance',
  site: 'torquehouse.example',
};
const GEARBOX = { name: 'Gearbox Garage Supply', slug: 'gearbox-garage-supply' };

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser.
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
});

/** Skips in the launch build, where there is no Parts login and no Parts section. */
async function fullAppOnly(page: Page) {
  const front = await page.request.get('/parts-shop/login');
  test.skip(front.status() === 404, 'The Parts login is switched off in the launch build.');
}

const partsLogIn = (page: Page, email: string) => businessLogIn(page, '/parts-shop', email);

/** The sellers listed on a part's screen: its Sellers tab, opened. A part nobody sells has no such tab. */
async function sellers(page: Page) {
  const tabs = page.getByRole('tablist', { name: 'About this part' });
  await expect(tabs).toBeVisible();
  const tab = tabs.getByRole('tab', { name: /^Sellers/ });
  if (await tab.count()) {
    // A tap before the page's script has loaded does nothing: tap until the tab is the open one.
    await expect(async () => {
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  }
  return page.getByRole('region', { name: 'Where to buy' }).getByRole('listitem');
}

test('the parts front door is on the welcome screen, and nowhere in consumer navigation', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await fullAppOnly(page);

  // Signed out: the first welcome screen's Business login offers Parts Login next to Dealer and
  // Service Login.
  await page.goto('/');
  await page.getByRole('button', { name: 'Business login' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Dealer Login',
    'Service Login',
    'Parts Login',
  ]);
  await page.getByRole('menuitem', { name: 'Parts Login' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/login$/);
  const tabs = page.getByRole('navigation', { name: 'Parts access' });
  await expect(tabs.getByRole('link')).toHaveText(['Log In', 'Create Parts Account']);
  await expect(tabs.getByRole('link', { name: 'Log In' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'Create Parts Account' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/join$/);
  await expect(page.getByRole('heading', { name: 'List your parts.' })).toBeVisible();

  // Wrong credentials: one neutral answer, whether or not the address has an account.
  await tabs.getByRole('link', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: /Your parts/ })).toBeVisible();
  for (const email of ['nobody-here@carza.test', ADMIN]) {
    await page.getByLabel('Business email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password-1');
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page.locator('form').getByRole('alert')).toHaveText(
      'That email and password don’t match.',
    );
  }

  // Neither tab spills sideways on the narrowest phones.
  for (const path of ['/parts-shop/login', '/parts-shop/join']) {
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

  // A member is never shown the way in: not on Community, in Parts, on a part, or on a seller's page.
  await memberSignIn(page, 'buyer1@carza.test');
  for (const path of [
    '/',
    '/parts',
    '/parts/all',
    '/parts/p/cobb-accessport',
    `/parts/shop/${TORQUE.slug}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.locator('a[href^="/parts-shop"]'), path).toHaveCount(0);
  }
  // And a member who goes looking is offered the application, never the tools.
  await page.goto('/parts-shop');
  await expect(page).toHaveURL(/\/parts-shop\/join$/);
});

test('members see a seller’s own price on a part, and the way to buy it on the seller’s site', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);

  // The store's shelves: a price only where an approved shop has set one.
  await page.goto('/parts/all');
  const priced = page.getByRole('link', { name: /Accessport/ });
  await expect(priced).toContainText('From $725');
  await expect(priced).toContainText('1 seller');
  // A part nobody sells has no price. Its card opens its screen all the same.
  const unpriced = page.getByRole('main').getByRole('listitem').filter({ hasText: 'FlashPro' });
  await expect(unpriced).not.toContainText('From $');
  await expect(unpriced.getByRole('link')).toHaveAttribute('href', '/parts/p/hondata-flashpro');

  // The part's screen: the lowest price and who asks it, with the way out to that seller's own
  // website as the one main button.
  await priced.click();
  await expect(page).toHaveURL(/\/parts\/p\/cobb-accessport$/);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Accessport', level: 1 })).toBeVisible();
  await expect(main.getByText('$725', { exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: TORQUE.name })).toHaveAttribute(
    'href',
    `/parts/shop/${TORQUE.slug}`,
  );
  const wayOut = new RegExp(`Buy on ${TORQUE.site}`);
  const outside = async (link: Locator) => {
    await expect(link).toHaveAttribute('href', `https://${TORQUE.site}/products/cobb-accessport`);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAttribute('rel', /nofollow/);
  };
  await outside(main.getByRole('link', { name: wayOut }));
  // Carza takes no orders: no cart, no checkout, and the screen says whose price it is, whichever
  // tab is open.
  await expect(page.getByText(/CARZA doesn’t sell or ship them/)).toBeVisible();
  await expect(page.getByRole('button', { name: /add to cart|checkout|buy now/i })).toHaveCount(0);
  // Every seller is on the Sellers tab, each with its own price and its own way out.
  const seller = (await sellers(page)).filter({ hasText: TORQUE.name });
  await expect(seller).toContainText('$725');
  await expect(seller).toContainText('Verified seller');
  await outside(seller.getByRole('link', { name: wayOut }));
  await expect(page.getByText(/CARZA doesn’t sell or ship them/)).toBeVisible();

  // A part nobody has priced says so, and offers a search for prices where a seller would be.
  await page.goto('/parts/p/hondata-flashpro');
  await expect(
    main.getByText('No seller on Carza has put a price on this part yet.'),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: /Find prices online/ })).toHaveAttribute(
    'href',
    'https://www.google.com/search?tbm=shop&q=Hondata%20FlashPro',
  );
  await expect(main.getByRole('link', { name: /^Buy on/ })).toHaveCount(0);
  await expect(main.getByRole('tab')).toHaveText(['Details', 'Fits']);
  await expect(await sellers(page)).toHaveCount(0);
  // With no price on the screen, there is no note about prices either.
  await expect(page.getByText(/CARZA doesn’t sell or ship them/)).toHaveCount(0);
  // A part that isn't in the catalog isn't a page.
  expect(await opens(page, '/parts/p/not-a-part', 'x')).toBe(false);

  // The seller's page: what it sells, where it is based, and its prices, each with its own link.
  await page.goto('/parts/p/cobb-accessport');
  await main.getByRole('link', { name: TORQUE.name }).click();
  await expect(page).toHaveURL(new RegExp(`/parts/shop/${TORQUE.slug}$`));
  await expect(page.getByRole('heading', { name: TORQUE.name, level: 1 })).toBeVisible();
  await expect(page.getByText('Verified seller')).toBeVisible();
  await expect(page.getByText('Based in Austin, TX')).toBeVisible();
  const prices = page.getByRole('region', { name: 'Prices from this seller' });
  await expect(prices.getByRole('listitem')).toHaveCount(8);
  await expect(
    prices.getByRole('listitem').filter({ hasText: 'ATAK cat-back exhaust' }),
  ).toContainText('$1,499');
  // To the cent where the seller's price has cents.
  await expect(prices.getByRole('listitem').filter({ hasText: 'KO2' })).toContainText('$254.99');
  // Nothing the business told Carza in confidence is on its page.
  const html = await page.content();
  for (const secret of ['Torque House Performance LLC', '1912 S 1st St', 'marcus@', 'TX-0962208'])
    expect(html, `the public page must not carry "${secret}"`).not.toContain(secret);

  // A shop that is still waiting for Carza has no page, for a visitor or for a member.
  expect(await opens(page, `/parts/shop/${GEARBOX.slug}`, GEARBOX.name)).toBe(false);
});

test('a parts business applies, Carza approves it, and only then can it show a price', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.setTimeout(240_000); // an email round trip, two reviews, four sign-ins

  const tag = Date.now().toString(36);
  const email = `parts-${tag}@carza.test`;
  const name = `Redline Parts Co ${tag}`;
  const slug = `redline-parts-co-${tag}`;
  const legalName = `Redline Performance Parts ${tag} LLC`;
  const street = `${tag} Burnet Rd`;
  const site = `redline-${tag}.example`;
  // A catalog part the seed's shop has not priced.
  const part = { slug: 'apr-ecu-upgrade', name: 'ECU Upgrade', brand: 'APR' };
  const link = `https://${site}/products/${part.slug}`;

  /** What the public sees of this shop: its page, and its price on the part. */
  const publicly = () =>
    asVisitor(browser, baseURL, async (visitor) => {
      const page = await opens(visitor, `/parts/shop/${slug}`, name);
      await visitor.goto(`/parts/p/${part.slug}`);
      await expect(visitor.getByRole('heading', { name: part.name, level: 1 })).toBeVisible();
      const priced = (await (await sellers(visitor)).filter({ hasText: name }).count()) > 0;
      return { page, priced };
    });

  // --- Create Parts Account: nothing is accepted until every starred field is right.
  await page.goto('/parts-shop/join');
  const submit = page.getByRole('button', { name: 'Create Account & Request Approval' });
  await submit.click();
  await expect(page.getByText('Enter the legal name of your business.')).toBeVisible();
  await expect(page.getByText('Choose at least one kind of part.')).toBeVisible();
  await expect(page.getByText('Enter the address of your store’s website.')).toBeVisible();

  await page.getByLabel('Legal business name *').fill(legalName);
  await page.getByLabel('State of registration *').selectOption('TX');
  await page.getByLabel('Business address *').fill(street);
  await page.getByLabel('ZIP code *').fill('78701');
  await page.getByLabel('Shop name').fill(name);
  await page.getByRole('checkbox', { name: 'Tuning' }).check();
  await page.getByRole('checkbox', { name: 'Brakes' }).check();
  await page.getByLabel('About your shop').fill('Tunes and brake kits, shipped from Austin.');
  await page.getByLabel('Business phone *').fill('(512) 555-0166');
  await page.getByLabel('Full name *').fill('Robin Vale');
  await page.getByLabel('Job title *').fill('Owner');
  await page.getByLabel('Business email *').fill(email);
  await page.getByLabel('Password *', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password *').fill(PASSWORD);
  await page.getByRole('checkbox', { name: /I am authorized/ }).check();
  await page.getByRole('checkbox', { name: /I understand CARZA will review/ }).check();
  // An online store: its phone stays off its page unless it says otherwise.
  await expect(page.getByRole('checkbox', { name: /Show this phone number/ })).not.toBeChecked();
  // The website is where members buy: it has to be a real address of the store's own.
  for (const bad of ['redline dot com', `https://someone@${site}`, 'https://203.0.113.7']) {
    await page.getByLabel('Website *').fill(bad);
    await submit.click();
    await expect(
      page.getByText('Enter the full address, starting with https://'),
      bad,
    ).toBeVisible();
  }
  await page.getByLabel('Website *').fill(`https://www.${site}`);
  await submit.click();

  // --- The account exists but is not signed in, and nothing has gone to Carza yet.
  await expect(page.getByRole('heading', { name: 'Confirm your business email' })).toBeVisible();
  await page.goto('/parts-shop');
  await expect(page).toHaveURL(/\/parts-shop\/login\?next=%2Fparts-shop$/);

  // --- Confirming the email submits the saved application. No Parts Tools, and nothing public.
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(page.getByText('Only after approval')).toBeVisible();
  await expect(page.getByText('Tuning, Brakes')).toBeVisible();
  await page.goto('/parts-shop?welcome=1');
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
  // The applicant can look at their own page, and is told nobody else can.
  await page.goto(`/parts/shop/${slug}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText('Only your team can see this page.')).toBeVisible();
  expect(await publicly()).toEqual({ page: false, priced: false });
  await page.goto('/parts-shop/application');
  await signOutFromApplication(page);

  // --- Carza's admin finds it in the same queue as the service shops, named for what it is.
  await memberSignIn(page, ADMIN);
  await page.goto('/account/shop-applications');
  await expect(
    page.getByRole('main').getByRole('listitem').filter({ hasText: name }),
  ).toContainText('Parts shop');
  await openShopReview(page, name);
  const business = page.getByRole('region', { name: 'Business' });
  await expect(business).toContainText(legalName);
  await expect(business).toContainText(street);
  await expect(business).toContainText(email);
  const shopPage = page.getByRole('region', { name: 'Shop page' });
  await expect(shopPage).toContainText('Tuning, Brakes');
  await expect(shopPage).toContainText('Not shown');
  // The reviewer is told which website every price will have to link to.
  await expect(shopPage).toContainText(`has to link to a page on ${site}`);
  await expect(page.getByRole('region', { name: 'Prices' })).toContainText('No prices yet');
  await decide(page, 'Request information', 'Send request', 'Do you ship outside Texas?');
  await expect(page.getByText('More information needed').first()).toBeVisible();
  expect(await publicly()).toEqual({ page: false, priced: false });
  await page.goto('/');
  await signOutFromMenu(page);

  // --- The business reads Carza's message, answers, and sends the application back.
  await partsLogIn(page, email);
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'CARZA needs more information' })).toBeVisible();
  await expect(page.getByText('Do you ship outside Texas?')).toBeVisible();
  await page.getByRole('link', { name: 'Update and send back' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/application\/edit\?d=/);
  await expect(page.getByLabel('Legal business name *')).toHaveValue(legalName);
  await expect(page.getByLabel('Website *')).toHaveValue(`https://www.${site}`);
  await expect(page.getByRole('checkbox', { name: 'Brakes' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Engine' })).not.toBeChecked();
  await page
    .getByLabel('About your shop')
    .fill('Tunes and brake kits, shipped anywhere in the lower 48 from Austin.');
  for (const box of [/I am authorized/, /I understand CARZA will review/])
    await page.getByRole('checkbox', { name: box }).check();
  await page.getByLabel('Note for CARZA').fill('We ship to the lower 48.');
  await page.getByRole('button', { name: 'Send Back to CARZA' }).click();
  // Back on the application that was corrected (someone with several businesses lands on this one).
  await expect(page).toHaveURL(/\/parts-shop\/application\?d=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await signOutFromApplication(page);

  // --- Carza approves. The page is public; there are no prices yet.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, name);
  await expect(page.getByText('We ship to the lower 48.').first()).toBeVisible();
  await decide(page, 'Approve', 'Approve shop');
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Parts shop approved by Carza')).toBeVisible();
  expect(await publicly()).toEqual({ page: true, priced: false });
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/shop/${slug}`);
    await expect(visitor.getByText('Verified seller')).toBeVisible();
    await expect(visitor.getByText('lower 48')).toBeVisible();
    await expect(visitor.getByText('hasn’t put a price on any part')).toBeVisible();
    // The phone it kept off its page is not there; nor is anything it told Carza in confidence.
    const html = await visitor.content();
    for (const secret of [legalName, street, email, 'Robin Vale', '555-0166'])
      expect(html, `the public page must not carry "${secret}"`).not.toContain(secret);
  });
  await page.goto('/');
  await signOutFromMenu(page);

  // --- Parts Login → Welcome → the shop's own dashboard, named for the company, with its four tabs.
  await partsLogIn(page, email);
  await expect(page).toHaveURL(/\/dealer\/welcome\?d=/);
  await expect(page.getByText('Parts experience')).toBeVisible();
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  // The dashboard is named for the company, by the app's own rule: this run's name may end in an s.
  await expect(
    page.getByRole('heading', { name: shopDashboardTitle(name), level: 1 }),
  ).toBeVisible();
  const workspace = new URL(page.url()).pathname;
  await expectTabs(page, ['Parts Tools', 'Marketplace', 'Community', 'News']);
  // A parts shop has no Dealer Tools and no Service Tools: their screens send it back to its dashboard.
  for (const tool of ['inventory', 'leads', 'service', 'service/messages']) {
    await page.goto(`${workspace}/${tool}`);
    await expect(page, tool).toHaveURL(new RegExp(`${workspace}$`));
  }
  await expect(page.getByText('You haven’t priced any parts yet.')).toBeVisible();

  // --- Its price on a catalog part. The link has to be a page on its own website.
  await page.getByRole('link', { name: /^Prices/ }).click();
  await expect(page.getByRole('heading', { name: 'Prices', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your Prices (0)' })).toBeVisible();
  const add = page.getByRole('button', { name: 'Add Price' });
  await add.click();
  await expect(page.getByText('Choose a part.')).toBeVisible();
  // The catalog's parts are offered, except what Carza sells itself: that is Carza's alone to price.
  const choices = page.getByLabel('Part', { exact: true }).getByRole('option');
  await expect(choices.filter({ hasText: 'KAGU floor mats' })).toHaveCount(1);
  await expect(choices.filter({ hasText: 'Air freshener' })).toHaveCount(0);
  await page
    .getByLabel('Part', { exact: true })
    .selectOption({ label: `${part.brand} ${part.name}` });
  await page.getByLabel('Your price (USD)').fill('free');
  await page.getByLabel('Link to this part on your website').fill(link);
  await add.click();
  await expect(page.getByText(/Enter a price between/)).toBeVisible();
  await page.getByLabel('Your price (USD)').fill('1,049.50');
  // Somebody else's site, a look-alike of its own, and another site under its name: all refused.
  for (const elsewhere of [
    `https://example.org/products/${part.slug}`,
    `https://${site}.example.org/products/${part.slug}`,
    `https://shop.${site}/products/${part.slug}`,
  ]) {
    await page.getByLabel('Link to this part on your website').fill(elsewhere);
    await add.click();
    await expect(
      page.getByText(`The link must go to a page on your own website (${site}).`),
      elsewhere,
    ).toBeVisible();
  }
  await page.getByLabel('Link to this part on your website').fill(link);
  await add.click();
  await expect(page.getByText('Price added.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your Prices (1)' })).toBeVisible();
  const mine = page.getByRole('listitem', { name: `${part.brand} ${part.name}` });
  await expect(mine.getByLabel('Your price (USD)')).toHaveValue('1049.50');

  // --- Members see it: on the part, with the way to the seller's site, and on the shop's page.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/p/${part.slug}`);
    const seller = (await sellers(visitor)).filter({ hasText: name });
    await expect(seller).toContainText('$1,049.50');
    await expect(seller.getByRole('link', { name: new RegExp(`Buy on ${site}`) })).toHaveAttribute(
      'href',
      link,
    );
    await visitor.goto(`/parts/shop/${slug}`);
    await expect(
      visitor.getByRole('region', { name: 'Prices from this seller' }).getByRole('listitem'),
    ).toHaveCount(1);
  });

  // --- A new price replaces the old one.
  await mine.getByLabel('Your price (USD)').fill('999');
  await mine.getByRole('button', { name: 'Save Price' }).click();
  await expect(page.getByText('Price saved.')).toBeVisible();
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/p/${part.slug}`);
    await expect((await sellers(visitor)).filter({ hasText: name })).toContainText('$999');
  });

  // --- The owner pauses the shop page: the page and the price leave together, and come back together.
  await page.goto(`${workspace}/parts`);
  await expect(page.getByRole('heading', { name: 'Live in Parts' })).toBeVisible();
  await expect(page.getByLabel('Shop name')).toHaveAttribute('readonly', '');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Pause Shop Page' }).click();
  await expect(page.getByRole('heading', { name: 'Paused', exact: true })).toBeVisible();
  expect(await publicly()).toEqual({ page: false, priced: false });
  await page.getByRole('button', { name: 'Put Shop Page Back' }).click();
  await expect(page.getByRole('heading', { name: 'Live in Parts' })).toBeVisible();
  expect(await publicly()).toEqual({ page: true, priced: true });
  // Exit: back to the members' app and its six tabs, still signed in.
  await page.getByRole('button', { name: 'Exit Parts Tools' }).click();
  await toFeed(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(6);
  await signOutFromMenu(page);

  // --- Carza suspends the shop: its page and its price are gone at once, and its tools close.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, name, 'approved');
  // The reviewer sees every price the shop has set, with where it links.
  const priceList = page.getByRole('region', { name: 'Prices' });
  await expect(priceList).toContainText(`${part.brand} ${part.name}`);
  await expect(priceList).toContainText(link);
  await decide(page, 'Suspend', 'Suspend shop', 'Reported for selling parts it does not have.');
  await expect(page.getByText('Suspended', { exact: true }).first()).toBeVisible();
  expect(await publicly()).toEqual({ page: false, priced: false });
  await page.goto('/');
  await signOutFromMenu(page);
  await partsLogIn(page, email);
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Shop suspended' })).toBeVisible();
  await expect(page.getByText('Reported for selling parts it does not have.')).toBeVisible();
  await page.goto(`${workspace}/parts/prices`);
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
});

test('a shop that is still waiting has no page, no prices and no tools', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);

  await asVisitor(browser, baseURL, async (visitor) => {
    expect(await opens(visitor, `/parts/shop/${GEARBOX.slug}`, GEARBOX.name)).toBe(false);
  });
  // Its owner logs in and is shown where the application stands: no welcome, no dashboard.
  await partsLogIn(page, 'gearbox-owner@carza.test');
  await expect(page).toHaveURL(/\/parts-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(page.getByText('Interior, Electronics, Care & detailing')).toBeVisible();
  await expect(page.getByRole('link', { name: /Open Parts Tools/ })).toHaveCount(0);
  // They can see their own page, and are told nobody else can.
  await page.goto(`/parts/shop/${GEARBOX.slug}`);
  await expect(page.getByRole('heading', { name: GEARBOX.name, level: 1 })).toBeVisible();
  await expect(page.getByText('Only your team can see this page.')).toBeVisible();
  await expect(page.getByText('Verified seller')).toHaveCount(0);
});

test('a shop’s staff set prices; its page, its team and its settings are for the owner and admins', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  const part = 'Hondata FlashPro';

  await partsLogIn(page, 'torque-staff@carza.test');
  await expect(page.getByRole('heading', { name: `${TORQUE.name}’s Dashboard` })).toBeVisible({
    timeout: 15_000,
  });
  const workspace = new URL(page.url()).pathname;
  await expectTabs(page, ['Parts Tools', 'Marketplace', 'Community', 'News']);
  const tools = page.getByRole('main');
  await expect(tools.getByRole('link', { name: /^Prices/ })).toBeVisible();
  await expect(tools.getByRole('link', { name: /^Team/ })).toHaveCount(0);
  await expect(tools.getByRole('link', { name: /Business Settings/ })).toHaveCount(0);
  for (const closed of ['team', 'settings']) {
    expect(await opens(page, `${workspace}/${closed}`, /Team|Settings/), closed).toBe(false);
  }

  // The shop page: staff see it as it is, with no way to change or pause it.
  await page.goto(`${workspace}/parts`);
  await expect(page.getByRole('heading', { name: 'Shop Page', level: 1 })).toBeVisible();
  await expect(
    page.getByText('Only the shop’s owner and admins can change the shop page.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Pause Shop Page|Save Shop Page/ })).toHaveCount(0);

  // Prices are the whole team's: staff add one, and take it off again.
  await page.getByRole('link', { name: 'Manage Prices' }).click();
  await expect(page.getByRole('heading', { name: 'Prices', level: 1 })).toBeVisible();
  await page.getByLabel('Part', { exact: true }).selectOption({ label: part });
  const fresh = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add Price' }) });
  await fresh.getByLabel('Your price (USD)').fill('695');
  await fresh
    .getByLabel('Link to this part on your website')
    .fill(`https://www.${TORQUE.site}/products/hondata-flashpro`);
  await page.getByRole('button', { name: 'Add Price' }).click();
  await expect(page.getByText('Price added.')).toBeVisible();
  const mine = page.getByRole('listitem', { name: part });
  await expect(mine.getByLabel('Your price (USD)')).toHaveValue('695');
  page.once('dialog', (dialog) => void dialog.accept());
  await mine.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Price removed.')).toBeVisible();
  await expect(page.getByRole('listitem', { name: part })).toHaveCount(0);
});

test('Carza takes one price down without suspending the shop', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  const part = { label: 'EcuTek ECU tuning', slug: 'ecutek-tuning', name: 'ECU tuning' };
  const link = `https://${TORQUE.site}/products/${part.slug}`;
  const sold = () =>
    asVisitor(browser, baseURL, async (visitor) => {
      await visitor.goto(`/parts/p/${part.slug}`);
      await expect(visitor.getByRole('heading', { name: part.name, level: 1 })).toBeVisible();
      return (await (await sellers(visitor)).filter({ hasText: TORQUE.name }).count()) > 0;
    });

  // The shop's staff put a price on a part.
  await partsLogIn(page, 'torque-staff@carza.test');
  await expect(page.getByRole('heading', { name: `${TORQUE.name}’s Dashboard` })).toBeVisible({
    timeout: 15_000,
  });
  const workspace = new URL(page.url()).pathname;
  await page.goto(`${workspace}/parts/prices`);
  await page.getByLabel('Part', { exact: true }).selectOption({ label: part.label });
  const fresh = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add Price' }) });
  await fresh.getByLabel('Your price (USD)').fill('850');
  await fresh.getByLabel('Link to this part on your website').fill(link);
  await page.getByRole('button', { name: 'Add Price' }).click();
  await expect(page.getByText('Price added.')).toBeVisible();
  expect(await sold()).toBe(true);
  await page.getByRole('button', { name: 'Exit Parts Tools' }).click();
  await toFeed(page);
  await signOutFromMenu(page);

  // Carza's reviewer removes that one price. The shop stays approved, with its other prices.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, TORQUE.name, 'approved');
  const prices = page.getByRole('region', { name: 'Prices' });
  const row = prices.getByRole('listitem').filter({ hasText: part.label });
  await expect(row).toContainText(link);
  page.once('dialog', (dialog) => void dialog.accept());
  await row.getByRole('button', { name: `Remove the price for ${part.label}` }).click();
  await expect(page.getByText('Price removed.')).toBeVisible();
  await expect(prices.getByRole('listitem').filter({ hasText: part.label })).toHaveCount(0);
  // (The prices themselves: a price's photos are a list of their own inside its row.)
  await expect(prices.locator(':scope > ul > li')).toHaveCount(8);
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`Price removed by Carza for ${part.label}`).first()).toBeVisible();
  expect(await sold()).toBe(false);
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/shop/${TORQUE.slug}`);
    await expect(
      visitor.getByRole('region', { name: 'Prices from this seller' }).getByRole('listitem'),
    ).toHaveCount(8);
  });
});

test('a member reports a parts shop, and Carza’s admin finds it with the way to act on it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);

  await memberSignIn(page, 'buyer3@carza.test');
  await page.goto(`/parts/shop/${TORQUE.slug}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Report shop' }).click();
  await page.getByRole('radio', { name: 'Scam or fraud' }).check();
  await expect(page.getByRole('heading', { name: 'Report this shop' })).toBeVisible();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  // Reporting a shop offers no "Block": the other side is a business, not a member.
  await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  await signOutFromMenu(page);

  await memberSignIn(page, ADMIN);
  await page.goto('/account/reports');
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: TORQUE.name });
  await expect(card).toContainText(/parts_shop/i);
  await expect(card).toContainText('Scam or fraud');
  // A shop isn't deleted from the queue: its review page is where Carza suspends it.
  await expect(card.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/account\/shop-applications\/parts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: TORQUE.name, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible();
});

test('a seller adds its own photos to a part: members see them in the picture’s place, and Carza can take one down', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.slow(); // two logins, seven uploads, a visitor four times
  page.on('dialog', (dialog) => void dialog.accept());
  // A part no seed shop has priced and no other spec looks at.
  const part = {
    label: 'VIOFO A229 Pro dash cam',
    slug: 'viofo-dash-cam',
    name: 'A229 Pro dash cam',
    category: 'Electronics',
  };
  const link = `https://www.${TORQUE.site}/products/${part.slug}`;

  /** The stored files behind some pictures, in the order they are shown. */
  const filesOf = (pictures: Locator) =>
    pictures.evaluateAll((all) =>
      all.map((img) => {
        const src = img.getAttribute('src') ?? '';
        return new URL(src, location.href).searchParams.get('url') ?? src;
      }),
    );
  /** The stored file behind one picture. */
  const fileOf = async (picture: Locator) => {
    const [file] = await filesOf(picture);
    if (!file) throw new Error('There is no picture there.');
    return file;
  };
  /** What a stored file's own address answers: 200 while it is there. */
  const answer = async (file: string) => (await page.request.get(file)).status();
  const row = page.getByRole('listitem', { name: part.label });
  const photos = row.getByRole('group', { name: `Photos of ${part.label}` });
  const tiles = photos.locator('ul li img');
  const addPrice = async () => {
    await page.getByLabel('Part', { exact: true }).selectOption({ label: part.label });
    const fresh = page
      .locator('form')
      .filter({ has: page.getByRole('button', { name: 'Add Price' }) });
    await fresh.getByLabel('Your price (USD)').fill('189');
    await fresh.getByLabel('Link to this part on your website').fill(link);
    await page.getByRole('button', { name: 'Add Price' }).click();
    await expect(page.getByText('Price added.')).toBeVisible();
    await expect(row).toBeVisible();
  };
  const removePrice = async () => {
    await row.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByText('Price removed.')).toBeVisible();
    await expect(row).toHaveCount(0);
  };
  /** What a visitor finds in the picture's place of the part's screen. */
  const picturePlace = (visitor: Page) =>
    visitor.getByRole('region', { name: `${part.label} photos` });

  // --- The shop's staff: a part has to have the shop's price before it can have its photos.
  await partsLogIn(page, 'torque-staff@carza.test');
  await expect(page.getByRole('heading', { name: `${TORQUE.name}’s Dashboard` })).toBeVisible({
    timeout: 15_000,
  });
  const workspace = new URL(page.url()).pathname;
  await page.goto(`${workspace}/parts/prices`);
  await expect(page.getByRole('heading', { name: 'Prices', level: 1 })).toBeVisible();
  // Start without the price, whatever an earlier run left.
  if (await row.count()) await removePrice();
  await addPrice();
  await expect(photos.getByText(/^No photos yet\./)).toBeVisible();
  await expect(photos.getByText('0 of 4.')).toBeVisible();

  // --- A photo goes with its price: taking the price off deletes the photo's file too.
  await photos.getByLabel('Choose photos to add').setInputFiles(photo('alone.png'));
  await expect(tiles).toHaveCount(1);
  const alone = await fileOf(tiles);
  expect(alone).toMatch(/\/part-photos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
  expect(await answer(alone)).toBe(200);
  await removePrice();
  await expect.poll(() => answer(alone)).not.toBe(200);
  await addPrice();
  await expect(photos.getByText('0 of 4.')).toBeVisible();

  // --- Three at once, in the order they were picked. The first is the cover.
  await photos
    .getByLabel('Choose photos to add')
    .setInputFiles([photo('one.png'), photo('two.png'), photo('three.png')]);
  await expect(tiles).toHaveCount(3);
  await expect(photos.getByText('3 of 4.')).toBeVisible();
  const a = await fileOf(tiles.nth(0));
  const b = await fileOf(tiles.nth(1));
  const c = await fileOf(tiles.nth(2));
  expect(new Set([a, b, c]).size).toBe(3);
  await expect(photos.getByText('Cover', { exact: true })).toHaveCount(1);
  // The third moves to the front, a step at a time, and is the cover; then the second moves to the end.
  // (Moving a photo earlier does what a tile's star does, and a narrow tile has no star.)
  await photos.getByRole('button', { name: 'Move photo 3 earlier' }).click();
  await expect.poll(() => filesOf(tiles)).toEqual([a, c, b]);
  await photos.getByRole('button', { name: 'Move photo 2 earlier' }).click();
  await expect.poll(() => filesOf(tiles)).toEqual([c, a, b]);
  await photos.getByRole('button', { name: 'Move photo 2 later' }).click();
  await expect.poll(() => filesOf(tiles)).toEqual([c, b, a]);
  await expect(page.getByText('Photo order saved.').first()).toBeVisible();
  // Every button of a tile is inside it: none is cut off at its edge.
  const tile = await photos.locator('ul li').nth(1).boundingBox();
  const bin = await photos.getByRole('button', { name: 'Remove photo 2' }).boundingBox();
  if (!tile || !bin) throw new Error('The second photo and its buttons are not shown.');
  expect(bin.x + bin.width).toBeLessThanOrEqual(tile.x + tile.width);
  // A teammate has the same screen open, from before the fourth photo goes on.
  const teammate = await page.context().newPage();
  await teammate.goto(`${workspace}/parts/prices`);
  const theirs = teammate
    .getByRole('listitem', { name: part.label })
    .getByRole('group', { name: `Photos of ${part.label}` });
  await expect(theirs.getByText('3 of 4.')).toBeVisible();
  // Two more are picked with room for one: a part holds 4.
  await photos
    .getByLabel('Choose photos to add')
    .setInputFiles([photo('four.png'), photo('five.png')]);
  await expect(tiles).toHaveCount(4);
  await expect(photos.getByText('4 of 4.')).toContainText('Remove one to add another.');
  await expect(photos.getByRole('button', { name: 'Add photos' })).toBeDisabled();
  const d = await fileOf(tiles.nth(3));
  // The teammate's screen still shows room for one. Their photo goes up and is turned away: the part
  // is full, and the file that was uploaded for it is not left behind.
  const slot = teammate.waitForResponse(
    (response) => response.url().endsWith('/api/uploads') && response.ok(),
  );
  await theirs.getByLabel('Choose photos to add').setInputFiles(photo('late.png'));
  const late = ((await (await slot).json()) as { path: string }).path;
  await expect(
    theirs.getByText('A part holds up to 4 photos. Remove one to add another.'),
  ).toBeVisible();
  await expect
    .poll(() => answer(`${a.slice(0, a.indexOf('/part-photos/'))}/part-photos/${late}`))
    .not.toBe(200);
  await expect(theirs.getByText('4 of 4.')).toBeVisible();
  await teammate.close();
  await page.reload();
  await expect.poll(() => filesOf(tiles)).toEqual([c, b, a, d]);

  // --- A visitor: the seller's photos are in the picture's place, which is the size it is on a part
  // that has no picture. The first photo is beside the seller's name and price, here and on its page.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/p/${part.slug}`);
    await expect(visitor.getByRole('heading', { name: part.name, level: 1 })).toBeVisible();
    const place = picturePlace(visitor);
    await expect.poll(() => filesOf(place.getByRole('img'))).toEqual([c, b, a, d]);
    const first = place.getByRole('img', { name: `${part.label}, photo 1 of 4` });
    await expect
      .poll(() => first.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    // One at a time: the next one comes with the arrow.
    await expect(place.locator('[aria-live]')).toHaveText('Photo 1 of 4');
    await place.getByRole('button', { name: 'Next photo' }).click();
    await expect(place.locator('[aria-live]')).toHaveText('Photo 2 of 4');
    const withPhotos = await place.boundingBox();

    const rows = await sellers(visitor);
    const seller = rows.filter({ hasText: TORQUE.name });
    await expect(seller).toContainText('$189');
    expect(await filesOf(seller.locator('img'))).toEqual([c]);

    await visitor.goto(`/parts/shop/${TORQUE.slug}`);
    const priced = visitor
      .getByRole('region', { name: 'Prices from this seller' })
      .getByRole('listitem')
      .filter({ hasText: part.name });
    expect(await filesOf(priced.locator('img'))).toEqual([c]);

    // (Where there is no picture the box holds the category's icon and label: the label's parent.)
    await visitor.goto('/parts/p/noco-jump-starter');
    const without = await visitor
      .getByRole('main')
      .getByText(part.category, { exact: true })
      .locator('..')
      .boundingBox();
    if (!withPhotos || !without) throw new Error('A part’s screen is missing the picture’s place.');
    expect(Math.round(withPhotos.width)).toBe(Math.round(without.width));
    expect(Math.round(withPhotos.height)).toBe(Math.round(without.height));
    expect(withPhotos.width / withPhotos.height).toBeCloseTo(4 / 3, 1);
  });

  // --- The shop takes one down itself: its file goes with it.
  await photos.getByRole('button', { name: 'Remove photo 4' }).click();
  await expect(tiles).toHaveCount(3);
  await expect.poll(() => answer(d)).not.toBe(200);
  await page.getByRole('button', { name: 'Exit Parts Tools' }).click();
  await toFeed(page);
  await signOutFromMenu(page);

  // --- Carza's reviewer sees the shop's photos with its prices, opens one whole, and takes one down.
  // The price and the shop stay.
  await memberSignIn(page, ADMIN);
  await openShopReview(page, TORQUE.name, 'approved');
  const prices = page.getByRole('region', { name: 'Prices' });
  const shots = prices.getByRole('list', { name: `Photos of ${part.label}` });
  await expect(shots.getByRole('listitem')).toHaveCount(3);
  await expect(shots.getByRole('link', { name: `Open photo 1 of ${part.label}` })).toHaveAttribute(
    'href',
    c,
  );
  await shots.getByRole('button', { name: `Remove photo 1 of ${part.label}` }).click();
  await expect(page.getByText('Photo removed.')).toBeVisible();
  await expect(shots.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText(`Photo removed by Carza for ${part.label}`).first()).toBeVisible();
  await expect(prices.getByText(link)).toBeVisible();
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect.poll(() => answer(c)).not.toBe(200);
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/p/${part.slug}`);
    await expect.poll(() => filesOf(picturePlace(visitor).getByRole('img'))).toEqual([b, a]);
  });

  // --- Carza takes the price down: its photos and their files go with it, and the part's screen is
  // back to its category.
  await prices.getByRole('button', { name: `Remove the price for ${part.label}` }).click();
  await expect(page.getByText('Price removed.')).toBeVisible();
  await expect(prices.getByText(link)).toHaveCount(0);
  for (const file of [a, b]) await expect.poll(() => answer(file)).not.toBe(200);
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/p/${part.slug}`);
    await expect(visitor.getByRole('heading', { name: part.name, level: 1 })).toBeVisible();
    await expect(picturePlace(visitor)).toHaveCount(0);
    await expect(visitor.getByRole('main').getByText(part.category, { exact: true })).toBeVisible();
  });
});
