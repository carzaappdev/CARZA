import { expect, test, type Browser, type Page } from '@playwright/test';

// Offers are part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides them,
// so this spec skips itself there.
//
// Three people, three browsers: a dealer and two buyers. The first buyer makes an offer, the dealer
// counters, the buyer accepts; the second buyer's offer can't also be accepted; the dealer records
// the sale, which completes the accepted offer and closes the other. Accepting never sells the car.
const PASSWORD = 'password1234';
const DEALER = 'lakeside-owner@carza.test';
const BUYER = { email: 'buyer1@carza.test', name: 'Jordan Reyes' };
const OTHER = { email: 'buyer2@carza.test', name: 'Priya Shah' };

async function newPerson(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  page.on('dialog', (dialog) => void dialog.accept());
  return { context, page };
}

async function buyerSignIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('New post')).toBeVisible();
}

async function offer(page: Page, listingId: string, amount: string, note?: string) {
  await page.goto(`/listings/${listingId}`);
  await page.getByRole('button', { name: 'Make an offer' }).click();
  await expect(
    page.getByText(/An accepted offer agrees a price; it isn’t a purchase/),
  ).toBeVisible();
  await page.getByLabel('Your offer (USD)').fill(amount);
  if (note) await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Send offer' }).click();
}

test('an offer is made, countered, accepted and completed by the sale, and never doubles up', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const dealer = await newPerson(browser);
  const front = await dealer.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow(); // three sign-ins and a negotiation

  // --- The dealer lists a car for this test.
  const stock = `OFFER${Date.now().toString(36).toUpperCase()}`;
  await dealer.page.goto('/dealer/login');
  await dealer.page.getByLabel('Business email').fill(DEALER);
  await dealer.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await dealer.page.getByRole('button', { name: 'Log In' }).click();
  await expect(dealer.page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  const dealerBase = new URL(dealer.page.url()).pathname;
  await dealer.page.goto(`${dealerBase}/inventory/new`);
  await dealer.page.getByLabel('Year').fill('2021');
  await dealer.page.getByLabel('Make').selectOption({ label: 'Porsche' });
  await dealer.page.getByLabel('Model').selectOption({ label: '911' });
  await dealer.page.getByLabel('Stock number').fill(stock);
  await dealer.page.getByLabel('Mileage').fill('9120');
  await dealer.page.getByLabel('Asking price (USD)').fill('252000');
  await dealer.page.getByRole('button', { name: 'Add to Inventory' }).click();
  await expect(dealer.page).toHaveURL(/\/inventory\/[0-9a-f-]{36}\?added=1$/);
  const listingId = /\/inventory\/([0-9a-f-]{36})/.exec(dealer.page.url())?.[1] ?? '';
  const car = '2021 Porsche 911';

  // --- The first buyer makes an offer. A second one on the same car isn't on the table.
  const buyer = await newPerson(browser);
  await buyerSignIn(buyer.page, BUYER.email);
  await offer(buyer.page, listingId, '240,000', 'Financing is arranged. I can collect this week.');
  await expect(
    buyer.page.getByText('Offer sent. You’ll be told when the dealer answers.'),
  ).toBeVisible();
  const mine = buyer.page.getByRole('link', { name: /Your offer: \$240,000/ });
  await expect(mine).toContainText('Waiting for the dealer’s answer.');
  await expect(buyer.page.getByRole('button', { name: 'Make an offer' })).toHaveCount(0);

  // --- The dealer sees it on the dashboard and on the car, and counters.
  await dealer.page.goto(dealerBase);
  await expect(dealer.page.getByRole('link', { name: /Listing Activity & Offers/ })).toContainText(
    /[1-9]/,
  );
  await dealer.page.goto(`${dealerBase}/inventory`);
  const card = dealer.page.getByRole('listitem').filter({ hasText: stock });
  await card.getByRole('link', { name: '1 offer' }).click();
  await expect(dealer.page).toHaveURL(/\/activity#offers$/);
  // Offer cards are the unordered lists; the activity feed below them is an ordered one.
  const offers = dealer.page.locator('main ul > li');
  const theirs = offers.filter({ hasText: BUYER.name }).filter({ hasText: car });
  await expect(theirs).toContainText('$240,000');
  await expect(theirs).toContainText('Financing is arranged. I can collect this week.');
  await expect(theirs).toContainText('Waiting for your answer.');
  await theirs.getByRole('button', { name: 'Counter', exact: true }).click();
  // The buyer's own figure isn't a counteroffer.
  await theirs.getByLabel('Counteroffer amount (USD)').fill('240000');
  await theirs.getByRole('button', { name: 'Send Counteroffer' }).click();
  await expect(theirs.getByRole('alert')).toContainText('Accept it, or name a different price.');
  await theirs.getByLabel('Counteroffer amount (USD)').fill('246000');
  await theirs.getByLabel('Note to the buyer (optional)').fill('We can do 246 with new tires.');
  await theirs.getByRole('button', { name: 'Send Counteroffer' }).click();
  await expect(dealer.page.getByText('Counteroffer sent. The buyer has been told.')).toBeVisible();
  await expect(theirs).toContainText('Countered $246,000');
  await expect(theirs.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);

  // --- The buyer is told, and accepts the counteroffer.
  await buyer.page.goto('/notifications');
  const countered = buyer.page.getByRole('link', {
    name: new RegExp(`The dealer made a counteroffer of \\$246,000 on the ${car}`),
  });
  await expect(countered).toBeVisible();
  await countered.click();
  await expect(buyer.page).toHaveURL(/\/account\/offers$/);
  const myOffer = buyer.page.getByRole('listitem').filter({ hasText: car }).first();
  await expect(myOffer).toContainText('The dealer countered at $246,000.');
  await expect(myOffer).toContainText('We can do 246 with new tires.');
  await myOffer.getByRole('button', { name: 'Accept $246,000' }).click();
  await expect(
    buyer.page.getByText('Accepted. The dealer will be in touch to complete the sale.'),
  ).toBeVisible();
  await expect(myOffer).toContainText('Agreed at $246,000.');
  await expect(myOffer).not.toContainText(/sold|purchased/i);

  // --- Accepting did not sell the car: it is still on the Marketplace, and still Active for the dealer.
  await buyer.page.goto(`/listings/${listingId}`);
  await expect(buyer.page.getByRole('heading', { name: car })).toBeVisible();
  await expect(buyer.page.getByText('This car has been sold')).toHaveCount(0);
  await dealer.page.goto(`${dealerBase}/inventory`);
  await expect(card).toContainText('Active');

  // --- A second buyer offers more. It can't be accepted while the first agreement stands.
  const other = await newPerson(browser);
  await buyerSignIn(other.page, OTHER.email);
  await offer(other.page, listingId, '250000');
  await expect(
    other.page.getByText('Offer sent. You’ll be told when the dealer answers.'),
  ).toBeVisible();
  await dealer.page.goto(`${dealerBase}/activity`);
  const second = offers.filter({ hasText: OTHER.name }).filter({ hasText: car });
  await second.getByRole('button', { name: 'Accept', exact: true }).click();
  await second.getByRole('button', { name: 'Accept Offer' }).click();
  await expect(second.getByRole('alert')).toContainText(
    'Another offer on this car is already accepted. Decline that one first.',
  );
  await expect(theirs).toContainText('Accepted');
  await expect(theirs).toContainText('Agreed at $246,000. Record the sale when it completes.');

  // --- The dealer records the sale. The form starts from the agreed price.
  await dealer.page.goto(`${dealerBase}/inventory/${listingId}/sale`);
  await expect(dealer.page.getByText(`Accepted offer: $246,000 from ${BUYER.name}`)).toBeVisible();
  await expect(dealer.page.getByLabel('Sale price (USD)')).toHaveValue('246000');
  await dealer.page.getByRole('button', { name: 'Record Sale' }).click();
  await expect(dealer.page.getByText('Sale recorded. The car is in Past / Sold.')).toBeVisible();

  // The accepted offer is completed by the sale; the other is closed and that buyer is told why.
  await dealer.page.goto(`${dealerBase}/activity`);
  await expect(theirs).toContainText('Completed');
  await expect(theirs).toContainText('Sale recorded on Carza');
  await expect(theirs.getByRole('button')).toHaveCount(0);
  await expect(second).toContainText('Closed');
  await expect(second.getByRole('button')).toHaveCount(0);
  const feed = dealer.page.locator('main ol').last();
  for (const line of [
    `${car} received an offer`,
    'Counteroffer sent',
    'Counteroffer accepted',
    'Offer completed by the sale',
    'Offer closed',
  ])
    await expect(feed).toContainText(line);

  await other.page.goto('/notifications');
  await expect(
    other.page.getByRole('link', {
      name: new RegExp(`The ${car} has been sold\\. Your offer is closed\\.`),
    }),
  ).toBeVisible();
  await other.page.goto('/account/offers');
  const closed = other.page.getByRole('listitem').filter({ hasText: car }).first();
  await expect(closed).toContainText('Closed: the car is no longer for sale.');
  await expect(closed.getByRole('button')).toHaveCount(0);

  await buyer.page.goto('/account/offers');
  await expect(myOffer).toContainText('The sale was recorded on Carza. Agreed price: $246,000.');
  await expect(myOffer.getByRole('button')).toHaveCount(0);

  // Nothing on the buyer's page is wider than a phone.
  const overflow = await buyer.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await dealer.context.close();
  await buyer.context.close();
  await other.context.close();
});
