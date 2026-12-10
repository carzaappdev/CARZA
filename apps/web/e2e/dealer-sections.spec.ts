import { expect, test, type Page } from '@playwright/test';
import { memberSignIn, PASSWORD } from './helpers';

// The dealer login also has Marketplace, Community and News (the owner, 2026-12-10). Part of the full
// app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides the dealer area, so this spec
// skips itself there.
//
// Someone working in Dealer Tools has four tabs: Dealer Tools, Marketplace, Community, News. Members
// keep their six, with nothing dealer-only among them. Which set a person gets follows the door they
// came in through, and the server checks their dealership membership before showing the dealer's.
const DEALER = 'metro-staff@carza.test';
// Volt & Velvet is still waiting for Carza's approval in the seed.
const PENDING_OWNER = 'volt-owner@carza.test';
const MEMBER = 'buyer3@carza.test';
/** The dealer login's mark (lib/dealer-door). */
const MARK = '__Host-carza_dealer';
const DEALER_TABS = ['Dealer Tools', 'Marketplace', 'Community', 'News'];
const MEMBER_TABS = ['Community', 'Marketplace', 'News', 'My Garage', 'Profile', 'Coastal Drive'];

test.beforeEach(async ({ page }) => {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer access is switched off in the launch build.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Dealer Login, through the welcome, to the dashboard. Answers with the dealership's own address. */
async function dealerLogIn(page: Page, email = DEALER) {
  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname;
}

/** The main tabs on screen (the bar on a phone, the header on a wide screen), by name, in order. */
const mainTabs = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link');
const tabNames = (page: Page) =>
  mainTabs(page).evaluateAll((links) =>
    links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim()),
  );
const expectTabs = (page: Page, names: string[]) =>
  expect.poll(() => tabNames(page)).toEqual(names);
const currentTab = (page: Page) =>
  page.getByRole('navigation', { name: 'Main' }).locator('[aria-current="page"]');
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });

/** A seed account's first visit to the feed goes through first-run setup: skip whatever is there. */
async function toFeed(page: Page) {
  const composer = page.getByLabel('New post');
  const next = page.getByRole('button', { name: /^(Skip for now|Start exploring)$/ });
  await expect(composer.or(next).first()).toBeVisible();
  await expect(async () => {
    if (await composer.isVisible()) return;
    await next.click({ timeout: 2_000 }).catch(() => undefined);
    await expect(composer).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

async function signOutFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Join Carza' }).first()).toBeVisible();
}

test('the dealer login has Dealer Tools, Marketplace, Community and News', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The tabs at the bottom of a phone.');
  const dashboard = await dealerLogIn(page);

  // The dealer screens are as they were, with the four tabs under them.
  await expectTabs(page, DEALER_TABS);
  await expect(currentTab(page)).toHaveAccessibleName('Dealer Tools');
  await expect(page.getByRole('link', { name: /Manage Inventory/ })).toBeVisible();

  // Marketplace, with its own sections across the top, and the dealer's tabs still under it.
  await tab(page, 'Marketplace').click();
  await expect(page).toHaveURL(/\/search/);
  await expect(page.getByRole('navigation', { name: 'Marketplace' }).getByRole('link')).toHaveText([
    'Cars',
    'Parts',
    'Services',
  ]);
  await expectTabs(page, DEALER_TABS);
  await expect(currentTab(page)).toHaveAccessibleName('Marketplace');
  // None of the members' own tabs, and still the same after the server draws the page afresh.
  await page.reload();
  await expectTabs(page, DEALER_TABS);
  await page
    .getByRole('navigation', { name: 'Marketplace' })
    .getByRole('link', { name: 'Parts' })
    .click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(currentTab(page)).toHaveAccessibleName('Marketplace');

  // Community: the feed, to read and post in like any member.
  await tab(page, 'Community').click();
  await toFeed(page);
  await expectTabs(page, DEALER_TABS);
  await expect(currentTab(page)).toHaveAccessibleName('Community');
  await page
    .getByRole('navigation', { name: 'Community' })
    .getByRole('link', { name: 'Watch' })
    .click();
  await expect(page).toHaveURL(/\/reels$/);
  await expect(currentTab(page)).toHaveAccessibleName('Community');

  // News.
  await tab(page, 'News').click();
  await expect(page).toHaveURL(/\/news$/);
  await expectTabs(page, DEALER_TABS);
  await expect(currentTab(page)).toHaveAccessibleName('News');

  // And back to the tools, at the dealership the person is working in.
  await tab(page, 'Dealer Tools').click();
  await expect(page).toHaveURL(new RegExp(`${dashboard}$`));
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();

  // Nothing spills sideways with the bar on the narrowest phones.
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [dashboard, '/search', '/news']) {
    await page.goto(path);
    await expectTabs(page, DEALER_TABS);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `${path} at 320px`,
    ).toBeLessThanOrEqual(1);
  }
});

test('Exit and signing out both end the dealer login’s tabs; the door decides which set you get', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The tabs at the bottom of a phone.');

  // The same person, in through the members' door: the six tabs, and nothing dealer-only anywhere.
  await memberSignIn(page, DEALER);
  await expectTabs(page, MEMBER_TABS);
  await expect(page.getByRole('link', { name: /dealer tools/i })).toHaveCount(0);
  await page.goto('/search');
  await expectTabs(page, MEMBER_TABS);
  await page.goto('/');
  await signOutFromMenu(page);

  // In through Dealer Login: the dealer's four, on the tools and on the sections.
  await dealerLogIn(page);
  await tab(page, 'News').click();
  await expect(page).toHaveURL(/\/news$/);
  await expectTabs(page, DEALER_TABS);

  // Exit (the door at the top of every dealer screen) leaves for the members' app, still signed in.
  await tab(page, 'Dealer Tools').click();
  await page.getByRole('button', { name: 'Exit Dealer Tools' }).click();
  await toFeed(page);
  await expectTabs(page, MEMBER_TABS);
  await expect(page.getByRole('link', { name: /dealer tools/i })).toHaveCount(0);
  await page.goto('/news');
  await expectTabs(page, MEMBER_TABS);

  // Opening Dealer Tools again brings the dealer's tabs back...
  await page.goto('/dealer');
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await tab(page, 'Marketplace').click();
  await expect(page).toHaveURL(/\/search/);
  await expectTabs(page, DEALER_TABS);

  // ...until the person signs out. Signing in as a member afterwards starts in the members' app.
  await page.goto('/');
  await toFeed(page);
  await signOutFromMenu(page);
  await memberSignIn(page, DEALER);
  await expectTabs(page, MEMBER_TABS);
  await page.goto('/search');
  await expectTabs(page, MEMBER_TABS);
});

/** The id of the login a signed-in page holds, read from its session token as the server reads it. */
async function loginIdOf(page: Page) {
  const parts = (await page.context().cookies())
    .filter((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const stored = decodeURIComponent(parts.map((cookie) => cookie.value).join(''));
  const session = JSON.parse(
    stored.startsWith('base64-') ? Buffer.from(stored.slice(7), 'base64url').toString() : stored,
  ) as { access_token: string };
  const claims = JSON.parse(
    Buffer.from(session.access_token.split('.')[1] ?? '', 'base64url').toString(),
  ) as { session_id: string };
  return claims.session_id;
}

/** Gives this browser a dealer mark by hand, as anyone can for themselves, and draws the page afresh. */
async function plantMark(page: Page, value: string, baseURL: string) {
  // A `__Host-` cookie can only be made for a secure address; the browser sends it to localhost all
  // the same, as it does the one the server sets.
  const url = baseURL.replace(/^http:/, 'https:');
  await page.context().addCookies([{ name: MARK, value, url, secure: true }]);
  await page.goto('/search');
  // It is still there when the tabs are looked at: nothing has thrown it away on the way.
  const held = (await page.context().cookies()).find((cookie) => cookie.name === MARK);
  expect(held?.value).toBe(value);
}

test('a mark made by hand is believed for nobody but a member of the dealership it names', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The tabs at the bottom of a phone.');
  const site = baseURL ?? '';
  const metro = (await dealerLogIn(page)).split('/').pop() ?? '';
  expect(metro).toMatch(/^[0-9a-f-]{36}$/);
  // What a real mark looks like: the dealership, then the login it was set in.
  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === MARK)?.value)
    .toBe(`${metro}.${await loginIdOf(page)}`);

  const someoneElse = async (email: string) => {
    const context = await browser.newContext({ ...testInfo.project.use });
    const other = await context.newPage();
    await other.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await memberSignIn(other, email);
    return other;
  };

  // A member with no dealership, with a well-made mark for Metro in their own login.
  const member = await someoneElse(MEMBER);
  await plantMark(member, `${metro}.${await loginIdOf(member)}`, site);
  await expectTabs(member, MEMBER_TABS);
  await expect(member.getByRole('link', { name: /dealer tools/i })).toHaveCount(0);
  // Marks that are not marks at all: the page is drawn as for anyone.
  for (const junk of ['not-a-mark', `${metro}`, `${metro}.${'9'.repeat(4000)}`]) {
    await plantMark(member, junk, site);
    await expectTabs(member, MEMBER_TABS);
  }
  // And the dealership's own screens stay shut, mark or no mark.
  await member.goto(`/dealer/${metro}`);
  await expect(member).not.toHaveURL(new RegExp(`/dealer/${metro}`));
  await member.context().close();

  // The owner of a dealership Carza has not approved: no dealer tabs for Metro, nor for their own.
  const applicant = await someoneElse(PENDING_OWNER);
  await plantMark(applicant, `${metro}.${await loginIdOf(applicant)}`, site);
  await expectTabs(applicant, MEMBER_TABS);
  await applicant.goto('/dealer/application');
  const own = /[?&]d=([0-9a-f-]{36})/.exec(
    (await applicant.locator('a[href*="/dealer/application/edit?d="]').getAttribute('href')) ?? '',
  )?.[1];
  expect(own, 'the pending dealership’s id').toBeTruthy();
  await plantMark(applicant, `${own}.${await loginIdOf(applicant)}`, site);
  await expectTabs(applicant, MEMBER_TABS);
  await expect(applicant.getByRole('link', { name: /dealer tools/i })).toHaveCount(0);
  await applicant.context().close();

  // A real member of Metro, in through the members' door. A mark from another login means nothing...
  const staff = await someoneElse(DEALER);
  await plantMark(staff, `${metro}.${await loginIdOf(page)}`, site);
  await expectTabs(staff, MEMBER_TABS);
  // ...and one in their own login is the same mark Dealer Tools would have given them.
  await plantMark(staff, `${metro}.${await loginIdOf(staff)}`, site);
  await expectTabs(staff, DEALER_TABS);
  await staff.context().close();
});

test('on a wide screen the sidebar lists the three sections, and the header carries the dealer’s tabs', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The sidebar and the header of a wide screen.');
  const dashboard = await dealerLogIn(page);

  // Under the tools: Marketplace, Community, News.
  const sections = page.getByRole('navigation', { name: 'Carza' });
  await expect(sections.getByRole('link')).toHaveText(['Marketplace', 'Community', 'News']);
  await expect(page.getByRole('navigation', { name: 'Dealer Tools' })).toBeVisible();

  await sections.getByRole('link', { name: 'Marketplace' }).click();
  await expect(page).toHaveURL(/\/search/);
  await expectTabs(page, DEALER_TABS);
  await expect(currentTab(page)).toHaveAccessibleName('Marketplace');
  await tab(page, 'Dealer Tools').click();
  await expect(page).toHaveURL(new RegExp(`${dashboard}$`));

  // The way out, at the foot of the sidebar (the door at the top of the screen is the same one).
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exit Dealer Tools' })).toHaveCount(2);
  await page.getByRole('complementary').getByRole('button', { name: 'Exit Dealer Tools' }).click();
  await toFeed(page);
  await expectTabs(page, MEMBER_TABS);
});
