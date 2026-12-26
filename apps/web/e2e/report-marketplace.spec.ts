import { expect, test, type Page } from '@playwright/test';
import { asVisitor, memberSignIn, signOutFromMenu } from './helpers';

// A car for sale and a dealership can be reported to Carza, the way a shop, a post or a reel can.
// The report goes to Carza's review queue with a way to the page where Carza acts on it.

const DEALER = { name: 'Lakeside Toyota Honda', slug: 'lakeside-toyota-honda' };
const MEMBER = 'buyer3@carza.test';
const ADMIN = 'admin@carza.test';

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Skips in the launch build, where there is no Marketplace. */
async function fullAppOnly(page: Page) {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');
}

/** Opens the first car on the dealership's page and answers with its id. */
async function openACar(page: Page) {
  await page.goto(`/dealers/${DEALER.slug}`);
  await page.locator('a[href^="/listings/"]').first().click();
  await expect(page).toHaveURL(/\/listings\/[0-9a-f-]{36}$/);
  return /\/listings\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
}

/** The control a report starts from: the "More" button next to who is selling, or on a page's header. */
const more = (page: Page) => page.getByRole('button', { name: 'More' });

test('a member reports a car for sale, and Carza’s admin finds it with the way to its page', async ({
  page,
}) => {
  await fullAppOnly(page);
  test.slow(); // two sign-ins, and a member's first one goes through setup

  await memberSignIn(page, MEMBER);
  const listingId = await openACar(page);
  await more(page).click();
  await page.getByRole('menuitem', { name: 'Report listing' }).click();
  await expect(page.getByRole('heading', { name: 'Report this listing' })).toBeVisible();
  // A car has a reason nothing else has.
  await page.getByRole('radio', { name: 'Stolen, or not theirs to sell' }).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  // No "Block": a car is reported as a listing, whoever is selling it.
  await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  await signOutFromMenu(page);

  // Carza's admin is told, and the alert opens the queue.
  await memberSignIn(page, ADMIN);
  await page.goto('/notifications');
  await page
    .getByRole('link', { name: 'A member reported a car for sale: Stolen, or not theirs to sell' })
    .first()
    .click();
  await expect(page).toHaveURL(/\/account\/reports$/);
  const card = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.locator(`a[href="/listings/${listingId}"]`) });
  await expect(card).toContainText(/listing/i);
  await expect(card).toContainText('Stolen, or not theirs to sell');
  // Not removed from the queue. A dealership's car is acted on through Carza's review of the
  // dealership, so the card leads there as well as to the car.
  await expect(card.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(card.getByRole('link', { name: 'Dealership review' })).toHaveAttribute(
    'href',
    /^\/account\/dealer-applications\/[0-9a-f-]{36}$/,
  );
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(new RegExp(`/listings/${listingId}$`));
  // Carza's admin acts on a car; they are not offered a report on it.
  await expect(page.getByRole('heading', { name: DEALER.name })).toBeVisible();
  await expect(more(page)).toHaveCount(0);
});

test('a member’s own car: its seller is not offered a report, another member is', async ({
  page,
}) => {
  await fullAppOnly(page);
  test.slow(); // three sign-ins

  // The seed's first buyer sells cars of their own. One that is on sale:
  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/account/listings');
  const onSale = page.getByRole('main').getByRole('link').filter({ hasText: 'Active' }).first();
  const listingId = /\/account\/listings\/([0-9a-f-]{36})\/edit/.exec(
    (await onSale.getAttribute('href')) ?? '',
  )?.[1];
  expect(listingId).toBeTruthy();
  await page.goto(`/listings/${listingId}`);
  await expect(page.getByRole('link', { name: 'Manage your listing' })).toBeVisible();
  await expect(more(page)).toHaveCount(0);
  await page.goto('/');
  await signOutFromMenu(page);

  await memberSignIn(page, MEMBER);
  await page.goto(`/listings/${listingId}`);
  await more(page).click();
  await page.getByRole('menuitem', { name: 'Report listing' }).click();
  // It names the other side as what they are here, and offers no "Block" in a report on a car.
  await expect(
    page.getByText('Reports are private. The seller won’t know it was you.'),
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Scam or fraud' }).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  await signOutFromMenu(page);

  // A member's car has no dealership to review: Carza takes it down from its own page.
  await memberSignIn(page, ADMIN);
  await page.goto('/account/reports');
  const card = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.locator(`a[href="/listings/${listingId}"]`) });
  await expect(card.getByRole('link', { name: 'Dealership review' })).toHaveCount(0);
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(new RegExp(`/listings/${listingId}$`));
  await expect(page.getByRole('button', { name: 'Remove listing (Carza admin)' })).toBeVisible();
});

test('a member reports a dealership; a visitor and its own team are not offered it', async ({
  page,
  browser,
  baseURL,
}) => {
  await fullAppOnly(page);
  test.slow(); // three sign-ins

  // A visitor has no account to report from.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/dealers/${DEALER.slug}`);
    await expect(visitor.getByRole('heading', { name: DEALER.name, level: 1 })).toBeVisible();
    await expect(more(visitor)).toHaveCount(0);
  });

  await memberSignIn(page, MEMBER);
  await page.goto(`/dealers/${DEALER.slug}`);
  await more(page).click();
  await page.getByRole('menuitem', { name: 'Report dealership' }).click();
  await expect(page.getByRole('heading', { name: 'Report this dealership' })).toBeVisible();
  // "Stolen" is a car's reason, not a business's.
  await expect(page.getByRole('radio', { name: /Stolen/ })).toHaveCount(0);
  await page.getByRole('radio', { name: 'False or misleading' }).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/');
  await signOutFromMenu(page);

  // The dealership's own people manage its page and its cars; they are not offered a report on them.
  await memberSignIn(page, 'lakeside-owner@carza.test');
  await page.goto(`/dealers/${DEALER.slug}`);
  await expect(page.getByRole('heading', { name: DEALER.name, level: 1 })).toBeVisible();
  await expect(more(page)).toHaveCount(0);
  await openACar(page);
  await expect(page.getByRole('link', { name: 'Manage in Dealer Tools' })).toBeVisible();
  await expect(more(page)).toHaveCount(0);
  await page.goto('/');
  await signOutFromMenu(page);

  await memberSignIn(page, ADMIN);
  await page.goto('/account/reports');
  // By its kind as well as its name: the seed has a shop whose name begins with the dealership's,
  // and a reported car of the dealership's has a link that says "Dealership review".
  const card = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: /dealership ·/i })
    .filter({ hasText: DEALER.name });
  await expect(card).toContainText('False or misleading');
  // Not removed from the queue: Carza's review of the dealership is where it is suspended.
  await expect(card.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/account\/dealer-applications\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: DEALER.name, level: 1 })).toBeVisible();
});
