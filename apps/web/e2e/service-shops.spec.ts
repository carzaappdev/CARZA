import { expect, test, type Browser, type Page } from '@playwright/test';
import { PASSWORD, memberSignIn, toFeed } from './helpers';

// The Service login is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build
// hides every business route and Marketplace → Services, so this spec skips itself there.
//
// It walks the whole path against the real local stack: Create Service Account → confirm the business
// email (read from the local mail catcher) → application pending → Carza asks for more → the shop
// answers → a Carza admin approves → the shop is listed under its services, in its area, and nowhere
// else → Service Login → Service Tools. And at every step before the approval, and after a pause or a
// suspension, the shop is not public.
const ADMIN = 'admin@carza.test';
// The local stack's mail catcher (supabase/config.toml, [local_smtp]): auth emails land here, not in an inbox.
const MAIL = 'http://127.0.0.1:54324';
// Seed shops (supabase/seed.sql): Apex Detailing is approved and sells no cars; Roadside Rescue Towing
// has applied and waits for Carza; Lakeside Toyota Honda is an approved dealer with a service shop.
const APEX = { name: 'Apex Detailing', slug: 'apex-detailing' };
const RESCUE = { name: 'Roadside Rescue Towing', slug: 'roadside-rescue-towing' };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Skips in the launch build, where there is no Service login and no Services section. */
async function fullAppOnly(page: Page) {
  const front = await page.request.get('/service-shop/login');
  test.skip(front.status() === 404, 'The Service login is switched off in the launch build.');
}

/** The confirmation link Supabase emailed to `address`, as a path on this site. */
async function confirmationPath(page: Page, address: string) {
  let path: string | null = null;
  await expect
    .poll(
      async () => {
        const found = await page.request.get(
          `${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`,
        );
        const id = ((await found.json()) as { messages: { ID: string }[] }).messages[0]?.ID;
        if (!id) return null;
        const message = (await (await page.request.get(`${MAIL}/api/v1/message/${id}`)).json()) as {
          HTML: string;
        };
        const link = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(message.HTML)?.[1];
        if (link) {
          const url = new URL(link.replaceAll('&amp;', '&'));
          path = url.pathname + url.search;
        }
        return path;
      },
      { timeout: 30_000, message: `a confirmation email for ${address}` },
    )
    .not.toBeNull();
  return path as unknown as string;
}

async function signOutFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Join Carza' }).first()).toBeVisible();
}

async function serviceLogIn(page: Page, email: string) {
  await page.goto('/service-shop/login');
  await page.getByLabel('Business email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
}

/** A visitor nobody has signed in as, in a browser of their own: what the public sees. */
async function asVisitor<T>(
  browser: Browser,
  baseURL: string | undefined,
  look: (page: Page) => Promise<T>,
) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  try {
    return await look(page);
  } finally {
    await context.close();
  }
}

const results = (page: Page) => page.getByRole('main').getByRole('listitem');

/**
 * Whether a page that may not be there opens for this person: its own heading, or "Page not found".
 * (Looked at, not asked for: these screens stream, so the address answers 200 either way.)
 */
async function opens(page: Page, path: string, heading: string | RegExp) {
  await page.goto(path);
  const there = page.getByRole('heading', { name: heading, level: 1 });
  const gone = page.getByRole('heading', { name: 'Page not found' });
  await expect(there.or(gone)).toBeVisible();
  return there.isVisible();
}

/** The main tabs on screen (the bar on a phone), by name, in order. */
const expectTabs = (page: Page, names: string[]) =>
  expect
    .poll(() =>
      page
        .getByRole('navigation', { name: 'Main' })
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim()),
        ),
    )
    .toEqual(names);

/** Carza's admin, already signed in, opens a shop in the review queue it is in. */
async function openShopReview(page: Page, name: string, queue = 'review') {
  await page.goto(`/account/shop-applications?q=${queue}`);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** The admin makes a decision on the shop whose review page is open. */
async function decide(page: Page, action: string, confirm: string, message?: string) {
  await page.getByRole('button', { name: action, exact: true }).click();
  if (message) await page.getByLabel(/^Message to the shop/).fill(message);
  await page.getByRole('button', { name: confirm }).click();
}

test('the service front door is on the welcome screen, and nowhere in consumer navigation', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await fullAppOnly(page);

  // Signed out: the first welcome screen offers Service Login next to Dealer Login.
  await page.goto('/');
  const doors = page.getByRole('navigation', { name: 'Business logins' });
  // Parts Login joins them when the parts business's side is built: no door leads nowhere.
  await expect(doors.getByRole('link')).toHaveText(['Dealer Login', 'Service Login']);
  await doors.getByRole('link', { name: 'Service Login' }).click();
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
    6,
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
      await expect(visitor.getByRole('heading', { name: 'Detailing', level: 1 })).toBeVisible();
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
  await expect(page.getByText('Detailing, Tint & Wraps')).toBeVisible();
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
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Service Login' })).toBeVisible();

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
  await expect(page.getByRole('checkbox', { name: /Mechanics/ })).not.toBeChecked();
  await page
    .getByLabel('About your shop')
    .fill('Paint correction, ceramic coating and XPEL window film, at your door.');
  for (const box of [/I am authorized/, /I understand CARZA will review/])
    await page.getByRole('checkbox', { name: box }).check();
  await page.getByLabel('Note for CARZA').fill('We install XPEL films only.');
  await page.getByRole('button', { name: 'Send Back to CARZA' }).click();
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();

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
    await expect(visitor.getByRole('heading', { name: 'Mechanics', level: 1 })).toBeVisible();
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
  // shop's own four tabs.
  await serviceLogIn(page, email);
  await expect(page).toHaveURL(/\/dealer\/welcome\?d=/);
  await expect(page.getByText('Service experience')).toBeVisible();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: `${name}’s Dashboard`, level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(`^${name}’s Dashboard`));
  const workspace = new URL(page.url()).pathname;
  await expectTabs(page, ['Service Tools', 'Marketplace', 'Community', 'News']);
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
  // Exit: back to the members' app and its six tabs, still signed in. (A new account's first visit to
  // the feed starts with the members' setup.)
  await page.getByRole('button', { name: 'Exit Service Tools' }).click();
  await toFeed(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(6);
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
    await expect(visitor.getByRole('heading', { name: 'Towing', level: 1 })).toBeVisible();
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
  await page.getByRole('checkbox', { name: /Mechanics/ }).check();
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
    await expect(visitor.getByRole('heading', { name: 'Mechanics', level: 1 })).toBeVisible();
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
    await expectTabs(staff, ['Dealer Tools', 'Marketplace', 'Community', 'News']);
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
