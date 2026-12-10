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
const OTHER_DEALER = 'volt-staff@carza.test';
const MEMBER = 'buyer3@carza.test';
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

test('the dealer tabs are only ever shown to a member of that dealership', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The tabs at the bottom of a phone.');
  const dealershipId = (await dealerLogIn(page)).split('/').pop() ?? '';
  expect(dealershipId).toMatch(/^[0-9a-f-]{36}$/);

  // The mark is an ordinary cookie: anyone can give themselves one. It is believed for nobody but a
  // member of the dealership it names.
  for (const email of [MEMBER, OTHER_DEALER]) {
    const context = await browser.newContext({ ...testInfo.project.use });
    await context.addCookies([{ name: 'carza_dealer', value: dealershipId, url: baseURL ?? '' }]);
    const someone = await context.newPage();
    await someone.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await memberSignIn(someone, email);
    await expectTabs(someone, MEMBER_TABS);
    await expect(someone.getByRole('link', { name: /dealer tools/i })).toHaveCount(0);
    await someone.goto('/search');
    await expectTabs(someone, MEMBER_TABS);
    // And the dealership's own screens stay shut, mark or no mark.
    await someone.goto(`/dealer/${dealershipId}`);
    await expect(someone).not.toHaveURL(new RegExp(`/dealer/${dealershipId}`));
    await context.close();
  }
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
