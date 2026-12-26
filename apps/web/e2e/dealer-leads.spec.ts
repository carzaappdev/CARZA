import { expect, test, type Browser, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Leads and test drives are part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch
// build hides them, so this spec skips itself there.
//
// Two people, two browsers: a buyer and a dealer. The buyer messages the dealer about a car and asks for
// a test drive; the dealer answers the lead and confirms, then moves, the test drive; each sees what
// the other did, in the dealership's own time zone.
const PASSWORD = 'password1234';
const DEALER = 'lakeside-owner@carza.test';
const DEALERSHIP = 'Lakeside Toyota Honda';
const BUYER = 'buyer1@carza.test';
const BUYER_NAME = 'Jordan Reyes';

const quiet = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  page.on('dialog', (dialog) => void dialog.accept());
};

async function newPerson(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await quiet(page);
  return { context, page };
}

async function dealerLogIn(page: Page) {
  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill(DEALER);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
}

const buyerSignIn = (page: Page) => memberSignIn(page, BUYER);

/** A datetime-local value `days` from now at `hour`:00, for the test-drive pickers. */
function localTime(days: number, hour: number) {
  const day = new Date(Date.now() + days * 24 * 3600_000).toISOString().slice(0, 10);
  return `${day}T${String(hour).padStart(2, '0')}:00`;
}

test('a buyer’s message and test drive request reach the dealer, and the answers reach the buyer', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const dealer = await newPerson(browser);
  const front = await dealer.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow(); // two sign-ins and a conversation back and forth

  // --- The dealer lists a car for this test (so no earlier conversation or request exists for it).
  const stock = `LEAD${Date.now().toString(36).toUpperCase()}`;
  await dealerLogIn(dealer.page);
  const dealerBase = new URL(dealer.page.url()).pathname;
  await dealer.page.goto(`${dealerBase}/inventory/new`);
  await dealer.page.getByLabel('Year').fill('2022');
  await dealer.page.getByLabel('Make').selectOption({ label: 'Porsche' });
  await dealer.page.getByLabel('Model').selectOption({ label: '911' });
  await dealer.page.getByLabel('Stock number').fill(stock);
  await dealer.page.getByLabel('Mileage').fill('3118');
  await dealer.page.getByLabel('Asking price (USD)').fill('248500');
  await dealer.page.getByRole('button', { name: 'Add to Inventory' }).click();
  await expect(dealer.page).toHaveURL(/\/inventory\/[0-9a-f-]{36}\?added=1$/);
  const listingId = /\/inventory\/([0-9a-f-]{36})/.exec(dealer.page.url())?.[1] ?? '';
  const car = '2022 Porsche 911';

  // --- The buyer finds it, writes to the dealer, and asks for a test drive.
  const buyer = await newPerson(browser);
  await buyerSignIn(buyer.page);
  await buyer.page.goto(`/listings/${listingId}`);
  await expect(buyer.page.getByRole('heading', { name: car })).toBeVisible();
  await buyer.page.getByRole('button', { name: 'Message dealer' }).click();
  await buyer.page
    .getByLabel('Your message')
    .fill('Is the 911 still available? Any service history?');
  await buyer.page.getByRole('button', { name: 'Send message' }).click();
  await expect(buyer.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  await expect(
    buyer.page.getByText('Is the 911 still available? Any service history?'),
  ).toBeVisible();
  await expect(
    buyer.page.getByText(`Your conversation with the team at ${DEALERSHIP}`),
  ).toBeVisible();

  await buyer.page.goto(`/listings/${listingId}`);
  await buyer.page.getByRole('button', { name: 'Request a test drive' }).click();
  await expect(buyer.page.getByText(/dealership’s time zone: C[SD]T/)).toBeVisible();
  await buyer.page.getByLabel('First choice').fill(localTime(3, 10));
  await buyer.page.getByLabel('Second choice (optional)').fill(localTime(4, 15));
  await buyer.page.getByLabel('Note (optional)').fill('Mornings are best.');
  await buyer.page.getByRole('button', { name: 'Send request' }).click();
  await expect(buyer.page.getByText('Request sent. The dealer will confirm a time.')).toBeVisible();
  // A second request for the same car isn't taken while the first is open.
  await buyer.page.getByRole('button', { name: 'Request a test drive' }).click();
  await buyer.page.getByLabel('First choice').fill(localTime(5, 11));
  await buyer.page.getByRole('button', { name: 'Send request' }).click();
  await expect(
    buyer.page.getByText('You already have a test drive request for this car.'),
  ).toBeVisible();
  await buyer.page.keyboard.press('Escape');

  // --- The dealer sees the lead, answers it, and the lead moves on from New.
  await dealer.page.goto(`${dealerBase}/leads`);
  const lead = dealer.page.getByRole('link', { name: new RegExp(`${BUYER_NAME}.*${car}`) });
  await expect(lead).toBeVisible();
  await expect(lead).toContainText('New');
  await lead.click();
  await expect(dealer.page.getByRole('heading', { name: BUYER_NAME })).toBeVisible();
  await expect(
    dealer.page.getByText('Is the 911 still available? Any service history?'),
  ).toBeVisible();
  await dealer.page.getByLabel('Message').fill('It is. Full Porsche service history, one owner.');
  // The message box sits clear of the dealer login's tabs at the bottom of the phone.
  const box = await dealer.page.getByLabel('Message').boundingBox();
  const bar = await dealer.page.getByRole('navigation', { name: 'Main' }).boundingBox();
  expect(box && bar && box.y + box.height <= bar.y).toBe(true);
  await dealer.page.getByRole('button', { name: 'Send' }).click();
  await expect(
    dealer.page.getByText('It is. Full Porsche service history, one owner.'),
  ).toBeVisible();
  await expect(
    dealer.page.getByRole('group', { name: 'Lead status' }).getByRole('button', { pressed: true }),
  ).toHaveText('In progress');

  // The buyer gets the reply (as the dealership, not as the person who typed it) and a notification.
  await buyer.page.goto('/notifications');
  await expect(buyer.page.getByRole('link', { name: /^Messages, \d+ unread$/ })).toBeVisible();
  const reply = buyer.page.getByRole('link', {
    name: new RegExp(`${DEALERSHIP}: “It is\\. Full Porsche service history`),
  });
  await expect(reply).toBeVisible();
  await reply.click();
  await expect(buyer.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  await expect(
    buyer.page.getByText('It is. Full Porsche service history, one owner.'),
  ).toBeVisible();

  // With the conversation open on both sides, the next messages arrive by themselves.
  await buyer.page
    .getByRole('textbox', { name: 'Message' })
    .fill('Great. Can I see the papers first?');
  await buyer.page.getByRole('button', { name: 'Send' }).click();
  await expect(dealer.page.getByText('Great. Can I see the papers first?')).toBeVisible();
  await dealer.page.getByLabel('Message').fill('Of course. They are in the office.');
  await dealer.page.getByRole('button', { name: 'Send' }).click();
  await expect(buyer.page.getByText('Of course. They are in the office.')).toBeVisible();
  await buyer.page.goto('/messages');
  await expect(
    buyer.page.getByRole('link', { name: new RegExp(`${DEALERSHIP}.*${car}`) }),
  ).toBeVisible();

  // --- The dealer confirms the test drive at the buyer's first choice.
  await dealer.page.goto(`${dealerBase}/test-drives`);
  await expect(dealer.page.getByText(/local time: C[SD]T/)).toBeVisible();
  const request = dealer.page
    .getByRole('listitem')
    .filter({ hasText: BUYER_NAME })
    .filter({ hasText: car });
  await expect(request).toContainText('Mornings are best.');
  await expect(request).toContainText(/10:00 AM C[SD]T · .* 3:00 PM C[SD]T/);
  await request.getByRole('button', { name: 'Confirm', exact: true }).click();
  await request.getByLabel('Note to the buyer (optional)').fill('Ask for Dana at the front desk.');
  await request.getByRole('button', { name: 'Confirm test drive' }).click();
  await expect(dealer.page.getByText('Confirmed. The buyer has been told.')).toBeVisible();
  await expect(request).toContainText('Confirmed');
  await expect(request).toContainText(/10:00 AM C[SD]T/);

  // The buyer sees it confirmed, with the place, the dealer's note and the same time and zone.
  await buyer.page.goto('/account/test-drives');
  const mine = buyer.page.getByRole('listitem').filter({ hasText: car });
  await expect(mine).toContainText('Confirmed');
  await expect(mine).toContainText(/10:00 AM C[SD]T/);
  await expect(mine).toContainText('Ask for Dana at the front desk.');
  await expect(mine).toContainText(DEALERSHIP);
  await buyer.page.goto('/notifications');
  await expect(
    buyer.page.getByRole('link', {
      name: new RegExp(
        `Your test drive of the ${car} at ${DEALERSHIP} is confirmed for .*, 10:00 AM C[SD]T\\.`,
      ),
    }),
  ).toBeVisible();

  // --- The dealer moves it to the afternoon; the buyer is told the new time.
  await request.getByRole('button', { name: 'Change time' }).click();
  await request.getByLabel('New time').fill(localTime(3, 14));
  await request.getByRole('button', { name: 'Move test drive' }).click();
  await expect(dealer.page.getByText('Moved. The buyer has been told the new time.')).toBeVisible();
  await expect(request).toContainText(/2:00 PM C[SD]T/);
  await buyer.page.goto('/account/test-drives');
  await expect(mine).toContainText(/2:00 PM C[SD]T/);
  await buyer.page.goto('/notifications');
  await expect(
    buyer.page.getByRole('link', {
      name: new RegExp(`Your test drive of the ${car} .* was moved to .*, 2:00 PM C[SD]T\\.`),
    }),
  ).toBeVisible();

  // --- The buyer cancels; the dealer sees it under Past.
  await buyer.page.goto('/account/test-drives');
  await mine.getByRole('button', { name: 'Cancel test drive' }).click();
  await expect(buyer.page.getByText('Cancelled. The dealer has been told.')).toBeVisible();
  await dealer.page.reload();
  await expect(request).toContainText('Cancelled');
  await expect(request.getByRole('button')).toHaveCount(0);

  // --- The dealer closes the lead as won, and it is all on the car's record.
  await dealer.page.goto(`${dealerBase}/leads`);
  await lead.click();
  await dealer.page.getByRole('button', { name: 'Won' }).click();
  await expect(
    dealer.page.getByRole('group', { name: 'Lead status' }).getByRole('button', { pressed: true }),
  ).toHaveText('Won');
  await dealer.page.goto(`${dealerBase}/activity`);
  const feed = dealer.page.locator('main ol').last();
  for (const line of [
    'New lead',
    'Lead answered',
    'Test drive requested',
    'Test drive confirmed',
    'Test drive moved',
    'Test drive cancelled',
    'Lead marked won',
  ])
    await expect(feed).toContainText(line);

  await dealer.context.close();
  await buyer.context.close();
});

test('a dealer is told about a test drive, and can write to a buyer who only asked for one', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const dealer = await newPerson(browser);
  const front = await dealer.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow(); // two sign-ins

  // A car from the seed that nobody has asked about yet.
  const car = '2017 Honda CR-V';
  await dealerLogIn(dealer.page);
  const dealerBase = new URL(dealer.page.url()).pathname;
  await dealer.page.goto(`${dealerBase}/inventory`);
  const inInventory = dealer.page
    .getByRole('listitem')
    .filter({ hasText: car })
    .first()
    .getByRole('link')
    .first();
  const listingId = /inventory\/([0-9a-f-]{36})/.exec(
    (await inInventory.getAttribute('href')) ?? '',
  );

  const buyer = await newPerson(browser);
  await memberSignIn(buyer.page, 'buyer3@carza.test');
  await buyer.page.goto(`/listings/${listingId?.[1]}`);
  await buyer.page.getByRole('button', { name: 'Request a test drive' }).click();
  await buyer.page.getByLabel('First choice').fill(localTime(3, 10));
  await buyer.page.getByRole('button', { name: 'Send request' }).click();
  await expect(buyer.page.getByText('Request sent. The dealer will confirm a time.')).toBeVisible();

  // The bell in Dealer Tools shows it. The alert says who, which car and when, and opens the request.
  await dealer.page.goto(dealerBase);
  await dealer.page.getByRole('link', { name: /^Notifications, \d+ new$/ }).click();
  await dealer.page
    .getByRole('link', {
      name: new RegExp(`Marcus Lee asked to test drive your ${car}: .*, 10:00 AM C[SD]T\\.`),
    })
    .click();
  await expect(dealer.page).toHaveURL(new RegExp(`${dealerBase}/test-drives$`));

  // The dealer writes. It opens a thread, already answered on the dealership's side.
  const words = 'Would you like to see the service records too?';
  const request = dealer.page
    .getByRole('listitem')
    .filter({ hasText: 'Marcus Lee' })
    .filter({ hasText: car });
  await request.getByRole('button', { name: 'Message' }).click();
  await expect(request.getByRole('button', { name: 'Send message' })).toBeDisabled();
  await request.getByLabel('Message to Marcus Lee').fill(words);
  await request.getByRole('button', { name: 'Send message' }).click();
  await expect(dealer.page).toHaveURL(/\/leads\/[0-9a-f-]{36}$/);
  await expect(dealer.page.getByText(words)).toBeVisible();
  await expect(
    dealer.page.getByRole('group', { name: 'Lead status' }).getByRole('button', { pressed: true }),
  ).toHaveText('In progress');

  // The buyer has it in Messages and answers it there.
  await buyer.page.goto('/messages');
  await buyer.page.getByRole('link', { name: new RegExp(`${DEALERSHIP}.*${car}`) }).click();
  await expect(buyer.page.getByText(words)).toBeVisible();
  await buyer.page.getByRole('textbox', { name: 'Message' }).fill('Yes, thank you.');
  await buyer.page.getByRole('button', { name: 'Send' }).click();

  // From now on the button opens that conversation.
  await dealer.page.goto(`${dealerBase}/test-drives`);
  await request.getByRole('link', { name: 'Message' }).click();
  await expect(dealer.page.getByText('Yes, thank you.')).toBeVisible();

  await dealer.context.close();
  await buyer.context.close();
});
