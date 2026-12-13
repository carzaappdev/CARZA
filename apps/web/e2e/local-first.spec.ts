import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { confirmationPath, memberSignIn, PASSWORD, toFeed } from './helpers';

// Local first (Mahdy, 2026-12-12): a member is asked where they drive when they join; the Marketplace's
// cars and the service shops start within 50 miles of them, with Nationwide beside that; and where
// nothing is for sale nearby yet, the whole list is shown with a line saying so.
// The sample dealers, cars and shops are all around Austin, TX, and so is buyer1's home ZIP code.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  const marketplace = await page.request.get('/search');
  test.skip(marketplace.status() === 404, 'Marketplace is switched off in the launch build.');
});

const area = (page: Page) => page.getByRole('navigation', { name: 'Search area' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const firstCar = (page: Page) => page.getByRole('article').first();
/** "Where do you drive?" on the Marketplace, asked of a member with no place saved. */
const ask = (page: Page) => page.getByRole('region', { name: 'Where do you drive?' });
const SALT_LAKE_CITY = { latitude: 40.7608, longitude: -111.891 };
const NOTHING_NEAR =
  'Nothing for sale within 50 miles of Salt Lake City, UT yet. Showing cars everywhere.';

/** Accounts and their emails: only ever against the local stack. */
function onlyLocally() {
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Joining is only tested against the local stack.',
  );
}

/** Joins Carza as a new member, as far as the first step of setup. Gives back who they are. */
async function join(page: Page) {
  const tag = randomUUID().slice(0, 13).replace('-', '_');
  const email = `joiner-${tag}@carza.test`;
  const username = `sam_${tag}`;
  await page.goto('/sign-up');
  await page.getByLabel('Display name').fill('Sam Rivera');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  return { email, username };
}
/** The filter form, in its sheet on a phone. */
async function openFilters(page: Page) {
  await page.getByRole('button', { name: /^Filters/ }).click();
  return page.getByRole('search', { name: 'Filter cars' });
}

test('a member sees the cars and shops near them first, with Nationwide beside it', async ({
  page,
  context,
  baseURL,
}) => {
  // Someone else picked a place on this phone before: it is not this member's.
  await context.addCookies([{ name: 'carza_zip', value: '10001', url: baseURL ?? '' }]);
  await memberSignIn(page, 'buyer1@carza.test');

  await page.goto('/search');
  await expect(heading(page)).toHaveText('Cars for sale near Austin, TX');
  await expect(ask(page)).toHaveCount(0);
  await expect(area(page).getByRole('link')).toHaveText(['Near Austin, TX', 'Nationwide']);
  await expect(area(page).locator('[aria-current]')).toHaveText('Near Austin, TX');
  // Measured from their place: each car says how far away it is.
  await expect(firstCar(page)).toContainText(/\d mi away/);

  // The distance can be changed without naming a place: it is still their own.
  let filters = await openFilters(page);
  await expect(filters.getByPlaceholder('Near Austin, TX')).toBeVisible();
  await filters.getByLabel('Distance').selectOption('10');
  await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/[?&]radius=10/);
  await expect(page).not.toHaveURL(/zip=/);
  await expect(heading(page)).toHaveText('Cars for sale near Austin, TX');

  await area(page).getByRole('link', { name: 'Nationwide' }).click();
  await expect(page).toHaveURL(/[?&]nationwide=1/);
  await expect(area(page).locator('[aria-current]')).toHaveText('Nationwide');
  await expect(heading(page)).toHaveText('Cars for sale');
  await expect(firstCar(page)).not.toContainText('mi away');

  // Nationwide stays while the list is sorted and filtered, and "near me" is one tap back.
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('price_asc');
  await expect(page).toHaveURL(/nationwide=1.*sort=price_asc/);
  filters = await openFilters(page);
  await filters.getByText('Coupe', { exact: true }).click();
  await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/body=coupe/);
  await expect(page).toHaveURL(/nationwide=1/);
  await expect(area(page).locator('[aria-current]')).toHaveText('Nationwide');
  await area(page).getByRole('link', { name: 'Near Austin, TX' }).click();
  await expect(page).not.toHaveURL(/nationwide/);
  await expect(heading(page)).toHaveText(/near Austin, TX$/);
  // A distance chosen while the list is nationwide is a distance from their own place.
  await area(page).getByRole('link', { name: 'Nationwide' }).click();
  await expect(area(page).locator('[aria-current]')).toHaveText('Nationwide');
  filters = await openFilters(page);
  await filters.getByLabel('Distance').selectOption('100');
  await filters.getByRole('button', { name: 'Show cars' }).click();
  await expect(page).toHaveURL(/[?&]radius=100/);
  await expect(page).not.toHaveURL(/nationwide/);
  await expect(area(page).locator('[aria-current]')).toHaveText('Near Austin, TX');

  // A place named in the link is the place, and taking it off again means everywhere.
  await page.goto('/search?zip=78704');
  await expect(heading(page)).toHaveText('Cars for sale near Austin, TX 78704');
  await expect(area(page)).toHaveCount(0);
  await page.getByRole('link', { name: /^Within 50 mi of Austin, TX 78704/ }).click();
  await expect(page).toHaveURL(/[?&]nationwide=1/);
  await expect(page).not.toHaveURL(/zip=/);
  await expect(area(page).locator('[aria-current]')).toHaveText('Nationwide');

  // Service shops: the same choice. (They go by the place last picked on the phone.)
  await page.goto('/parts/services/detailing?zip=78701');
  await expect(page.getByRole('button', { name: 'Near Austin, TX' })).toBeVisible();
  const distances = page.getByRole('navigation', { name: 'Distance' });
  await expect(distances.getByRole('link')).toHaveText([
    '10 mi',
    '25 mi',
    '50 mi',
    '100 mi',
    'Nationwide',
  ]);
  await expect(distances.locator('[aria-current]')).toHaveText('50 mi');
  await distances.getByRole('link', { name: 'Nationwide' }).click();
  await expect(page).toHaveURL(/[?&]r=all/);
  await expect(distances.locator('[aria-current]')).toHaveText('Nationwide');
});

test('a new member is asked where they drive, and where nothing is for sale nearby they get the whole list', async ({
  page,
  context,
}) => {
  onlyLocally();
  // The phone is in Salt Lake City, and its owner lets Carza use its location.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(SALT_LAKE_CITY);
  await join(page);

  // Setup comes to the question third: after what they like and the brands they follow.
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await expect(page.getByRole('heading', { name: 'Make Carza yours.' })).toBeVisible();
  await skip.click();
  await expect(page.getByRole('heading', { name: 'Choose your favorites.' })).toBeVisible();
  await skip.click();
  const question = page
    .locator('form')
    .filter({ has: page.getByRole('heading', { name: 'Where do you drive?' }) });
  await expect(question).toBeVisible();
  await expect(page.getByText('03 / 04')).toBeVisible();

  await question.getByRole('button', { name: 'Use my location' }).click();
  await expect(question.getByRole('status')).toHaveText(
    'You’re in Salt Lake City, UT. Continue to save it.',
  );
  await expect(page.getByLabel('ZIP code')).toHaveValue(/^84\d{3}$/);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Where do you drive?' })).toBeHidden();
  await toFeed(page);

  // No sample car is within 50 miles of Salt Lake City: the whole list, and a line saying so.
  // They have said where they drive, so the Marketplace does not ask again.
  await page.goto('/search');
  await expect(page.getByText(NOTHING_NEAR)).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
  await expect(page.getByRole('article').nth(1)).toBeVisible();
  await expect(area(page)).toHaveCount(0);
  await expect(heading(page)).toHaveText('Cars for sale');
  // The same on a later page of that list.
  await page.goto('/search?page=2');
  await expect(page.getByText(NOTHING_NEAR)).toBeVisible();
  await expect(firstCar(page)).toBeVisible();
  // "Closest first" has nothing to measure from in that list: the sort shows the order it is in.
  await page.goto('/search?sort=distance');
  await expect(page.getByText(NOTHING_NEAR)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveValue('newest');

  // A search with nothing nearby says it is the search that found nothing here.
  await page.goto('/search?q=range+rover');
  await expect(
    page.getByText('No matches within 50 miles of Salt Lake City, UT. Showing matches everywhere.'),
  ).toBeVisible();
  await expect(firstCar(page)).toContainText('Range Rover');
  // And one with nothing anywhere stays theirs: no promise of cars everywhere.
  await page.goto('/search?q=zzzz');
  await expect(page.getByRole('heading', { name: 'No cars match “zzzz”' })).toBeVisible();
  await expect(page.getByText(/everywhere\.$/)).toHaveCount(0);
  await expect(area(page).locator('[aria-current]')).toHaveText('Near Salt Lake City, UT');

  // A place named in the link is searched instead of their own.
  await page.goto('/search?zip=78701');
  await expect(heading(page)).toHaveText('Cars for sale near Austin, TX 78701');
  await expect(firstCar(page)).toContainText(/\d mi away/);
});

test('a member with no place saved is asked where they drive on the Marketplace', async ({
  page,
  context,
  baseURL,
}) => {
  onlyLocally();
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(SALT_LAKE_CITY);

  // A visitor is not asked.
  await page.goto('/search');
  await expect(heading(page)).toHaveText('Cars for sale');
  await expect(ask(page)).toHaveCount(0);

  // Someone who skipped the question in setup is: once more, where the answer matters.
  await join(page);
  await toFeed(page);
  await page.goto('/search');
  await expect(ask(page)).toBeVisible();
  await expect(heading(page)).toHaveText('Cars for sale');
  await expect(firstCar(page)).toBeVisible();
  // On the nationwide list too: its link names no place either.
  await page.goto('/search?nationwide=1');
  await expect(ask(page)).toBeVisible();
  // Not while they are searching a place of their own.
  await page.goto('/search?zip=78701');
  await expect(heading(page)).toHaveText('Cars for sale near Austin, TX 78701');
  await expect(ask(page)).toHaveCount(0);
  // A place picked on this phone keeps the list near it, but it is not a home: they are still asked.
  await context.addCookies([{ name: 'carza_zip', value: '78701', url: baseURL ?? '' }]);
  await page.goto('/search');
  await expect(area(page).locator('[aria-current]')).toHaveText('Near Austin, TX');
  await expect(ask(page)).toBeVisible();
  await context.clearCookies({ name: 'carza_zip' });

  // A ZIP code Carza doesn't know: it says so, and the question stays.
  await page.goto('/search');
  await ask(page).getByLabel('ZIP code').fill('00000');
  await ask(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('We don’t know that ZIP code.')).toBeVisible();
  await expect(ask(page)).toBeVisible();

  // "Use my location" finds the place; saving it answers the question for good, and hands the
  // keyboard on to the list's heading rather than dropping it at the top of the page.
  await ask(page).getByRole('button', { name: 'Use my location' }).click();
  await expect(ask(page).getByRole('status')).toHaveText(
    'You’re in Salt Lake City, UT. Save to keep it.',
  );
  await expect(ask(page).getByLabel('ZIP code')).toHaveValue(/^84\d{3}$/);
  await ask(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(NOTHING_NEAR)).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  await page.reload();
  await expect(page.getByText(NOTHING_NEAR)).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
});

test('“Not now” is kept with the account: the question is not asked again, on any phone', async ({
  page,
  browser,
}, testInfo) => {
  onlyLocally();
  const { email } = await join(page);
  await toFeed(page);
  await page.goto('/search');
  await expect(ask(page)).toBeVisible();

  const kept = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/auth/v1/user'),
  );
  // Once the account has it, the page the browser is holding is fetched again, without the question.
  // (Fetched, not fetched ahead: the Marketplace tab's link asks for this page too.)
  const fetchedAgain = page.waitForResponse((r) => {
    const sent = r.request().headers();
    return (
      sent.rsc === '1' && !sent['next-router-prefetch'] && new URL(r.url()).pathname === '/search'
    );
  });
  await ask(page).getByRole('button', { name: 'Not now' }).click();
  await expect(ask(page)).toHaveCount(0);
  await expect(heading(page)).toBeFocused();
  expect((await kept).ok()).toBe(true);
  await fetchedAgain;

  // Back from a car, the question has not come back with the list.
  await firstCar(page).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/listings\//);
  await page.goBack();
  await expect(firstCar(page)).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
  await page.reload();
  await expect(firstCar(page)).toBeVisible();
  await expect(ask(page)).toHaveCount(0);

  // Another phone, the same member.
  const other = await browser.newContext({ ...testInfo.project.use });
  const elsewhere = await other.newPage();
  await elsewhere.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(elsewhere, email);
  await elsewhere.goto('/search');
  await expect(elsewhere.getByRole('article').first()).toBeVisible();
  await expect(ask(elsewhere)).toHaveCount(0);
  await other.close();
});

// Signing out from the menu is in smoke.spec.ts, where it runs in both builds. These two need an
// account of their own: signing out everywhere would end the sample members' other sessions.
test('signing out of all devices, and deleting the account, forget the place picked on this phone', async ({
  page,
  context,
}) => {
  onlyLocally();
  const remembered = async () =>
    (await context.cookies()).find((cookie) => cookie.name === 'carza_zip')?.value;
  /** Picks a place on Events, as a member with no home saved: the phone remembers it. */
  const pick = async () => {
    await page.goto('/events');
    await page.getByRole('button', { name: 'Everywhere · set your ZIP' }).click();
    await page.getByLabel('ZIP code').fill('84101');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Near Salt Lake City, UT' })).toBeVisible();
    expect(await remembered()).toBe('84101');
  };
  const { email, username } = await join(page);
  await toFeed(page);

  await pick();
  await page.goto('/account/settings');
  await page.getByRole('button', { name: 'Sign out of all devices' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect(await remembered()).toBeUndefined();

  // Signed in again, they start from no place (the button `pick` looks for), and pick one again.
  await memberSignIn(page, email);
  await pick();
  await page.goto('/account/settings');
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel(/to confirm$/).fill(username);
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page.getByRole('link', { name: 'Join Carza' }).first()).toBeVisible();
  expect(await remembered()).toBeUndefined();
});
