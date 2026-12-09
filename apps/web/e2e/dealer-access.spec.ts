import { expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Dealer access is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build hides
// every dealer route, so this spec skips itself there.
//
// It walks the whole approved path against the real local stack: Create Dealer Account → confirm the
// business email (read from the local mail catcher) → application pending → upload a document →
// a Carza admin approves → Dealer Login → Welcome → Dealer Dashboard. And at every step before the
// approval, Dealer Tools stay shut.
const PASSWORD = 'password1234';
const ADMIN = 'admin@carza.test';
// The local stack's mail catcher (supabase/config.toml, [local_smtp]): auth emails land here, not in an inbox.
const MAIL = 'http://127.0.0.1:54324';

const PDF = {
  name: 'dealer-license.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n% Carza e2e test document\n'),
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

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

async function dealerLogIn(page: Page, email: string) {
  await page.goto('/dealer/login');
  await page.getByLabel('Business email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
}

test('the dealer front door is on the welcome screen, and nowhere in consumer navigation', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer access is switched off in the launch build.');

  // Signed out: the first welcome screen offers Dealer Login, which has two tabs.
  await page.goto('/');
  await page.getByRole('link', { name: 'Dealer Login' }).click();
  await expect(page).toHaveURL(/\/dealer\/login$/);
  const tabs = page.getByRole('navigation', { name: 'Dealer access' });
  await expect(tabs.getByRole('link')).toHaveText(['Log In', 'Create Dealer Account']);
  await expect(tabs.getByRole('link', { name: 'Log In' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'Create Dealer Account' }).click();
  await expect(page).toHaveURL(/\/dealer\/join$/);
  await expect(page.getByRole('heading', { name: 'Join as a dealer.' })).toBeVisible();
  await tabs.getByRole('link', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { name: /Your dealership/ })).toBeVisible();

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
  for (const path of ['/dealer/login', '/dealer/join']) {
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

  // A signed-in member (not a dealer) sees no dealer entry in the tabs, the header or their menu.
  await memberSignIn(page, 'buyer3@carza.test');
  await expect(page.getByRole('navigation', { name: 'Main' }).last().getByRole('link')).toHaveCount(
    5,
  );
  await expect(page.getByRole('link', { name: /dealer/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: /dealer/i })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // And a member who goes looking is offered the application, never the tools.
  await page.goto('/dealer');
  await expect(page).toHaveURL(/\/dealer\/join$/);
});

test('an address that already has an account is sent to log in, and keeps what was typed', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer access is switched off in the launch build.');

  const tag = Date.now().toString(36);
  const member = 'buyer3@carza.test'; // already a Carza member
  const legalName = `Second Street Motors ${tag} LLC`;

  await page.goto('/dealer/join');
  await page.getByLabel('Legal dealership name *').fill(legalName);
  await page.getByLabel('Dealer license state *').selectOption('TX');
  await page.getByLabel('Dealer license number *').fill(`s-${tag}`);
  await page.getByLabel('Licensed business address *').fill('75 Second St');
  await page.getByLabel('ZIP code *').fill('78701');
  await page.getByLabel('Business phone *').fill('(512) 555-0142');
  await page.getByLabel(/^Lot size/).selectOption('11-25');
  await page.getByLabel('Full name *').fill('Marcus Lee');
  await page.getByLabel('Job title *').fill('Owner');
  await page.getByLabel('Business email *').fill(member);
  await page.getByLabel('Password *', { exact: true }).fill('a-new-password-9');
  await page.getByLabel('Confirm password *').fill('a-new-password-9');
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await page.getByRole('button', { name: 'Create Account & Request Approval' }).click();

  // The same screen whether or not the address has an account, and it claims nothing it can't know:
  // no email goes to an address that already has one.
  const notice = page.getByRole('status').filter({ hasText: 'Confirm your business email' });
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText('We sent a link');
  await expect(notice).toContainText(`If ${member} is new to CARZA`);
  await expect(notice).toContainText('no email is sent');

  // Logging in with the account they already have opens the application with their answers in it.
  await notice.getByRole('link', { name: 'Log in' }).click();
  await page.getByLabel('Business email').fill(member);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page).toHaveURL(/\/dealer\/join$/, { timeout: 20_000 });
  await expect(page.getByLabel('Legal dealership name *')).toHaveValue(legalName);
  await expect(page.getByLabel('Dealer license number *')).toHaveValue(`s-${tag}`);
  await expect(page.getByLabel('ZIP code *')).toHaveValue('78701');
  await expect(page.getByLabel(/^Lot size/)).toHaveValue('11-25');
  await expect(page.getByLabel('Job title *')).toHaveValue('Owner');
  // The password typed for the account that was never made is kept nowhere.
  const kept = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
  expect(kept).not.toContain('a-new-password-9');
});

test('a dealership applies, Carza approves it, and only then do Dealer Tools open', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer access is switched off in the launch build.');
  test.slow(); // an email round trip, a file upload and three sign-ins

  const tag = Date.now().toString(36);
  const email = `dealer-${tag}@carza.test`;
  const name = `Harbor Motors ${tag}`;

  // --- Create Dealer Account: nothing is accepted until every starred field is right.
  await page.goto('/dealer/join');
  const submit = page.getByRole('button', { name: 'Create Account & Request Approval' });
  await submit.click();
  await expect(page.getByText('Enter the legal name on your dealer license.')).toBeVisible();
  await expect(page.getByText('Choose the state that issued your dealer license.')).toBeVisible();
  await expect(page.getByText('Choose your approximate lot capacity.')).toBeVisible();
  await expect(
    page.getByText('Confirm you are authorized to apply for this dealership.'),
  ).toBeVisible();

  await page.getByLabel('Legal dealership name *').fill(`${name} LLC`);
  await page.getByLabel('Public dealership name').fill(name);
  await page.getByLabel('Dealer license state *').selectOption('TX');
  await page.getByLabel('Dealer license number *').fill(`p-${tag}`);
  await page.getByLabel('Licensed business address *').fill('200 Harbor Way');
  await page.getByLabel('ZIP code *').fill('78701');
  await page.getByLabel('Business phone *').fill('(512) 555-0188');
  await page.getByLabel('Full name *').fill('Riley Harbor');
  await page.getByLabel('Job title *').fill('General Manager');
  await page.getByLabel('Business email *').fill(email);
  await page.getByLabel('Password *', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password *').fill('something-else-1');
  for (const box of await page.getByRole('checkbox').all()) await box.check();

  // Lot size is required, a website is not, and a malformed website is refused.
  await page.getByLabel('Dealership website').fill('harbor motors dot com');
  await submit.click();
  await expect(page.getByText('Choose your approximate lot capacity.')).toBeVisible();
  await expect(page.getByText('Enter the full address, starting with https://')).toBeVisible();
  await expect(page.getByText("Passwords don't match.")).toBeVisible();
  await page.getByLabel(/^Lot size/).selectOption('26-50');
  await page.getByLabel('Dealership website').fill('');
  await page.getByLabel('Confirm password *').fill(PASSWORD);
  await submit.click();

  // --- The account exists but is not signed in, and nothing has gone to Carza yet.
  await expect(page.getByRole('heading', { name: 'Confirm your business email' })).toBeVisible();
  await page.goto('/dealer');
  await expect(page).toHaveURL(/\/dealer\/login\?next=%2Fdealer$/);

  // --- Confirming the email submits the saved application. Still no Dealer Tools.
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/dealer\/application$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(page.getByText('Waiting for your documents')).toBeVisible();
  await expect(page.getByText('26–50 vehicles')).toBeVisible();
  await expect(page.getByText(`Texas · P-${tag.toUpperCase()}`)).toBeVisible();
  await page.goto('/dealer');
  await expect(page).toHaveURL(/\/dealer\/application$/);
  await page.goto('/dealer?welcome=1');
  await expect(page).toHaveURL(/\/dealer\/application$/);

  // --- A private verification document.
  await page.getByLabel('Choose a document to upload').setInputFiles(PDF);
  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByText('In progress')).toBeVisible();
  // A document row (name, date, Open, Remove) must not push the page wider than a phone.
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `application page at ${width}px`,
    ).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Dealer Login' })).toBeVisible();

  // --- Carza's admin reviews it: the applicant never could have.
  await memberSignIn(page, ADMIN);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Dealer applications' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  // Both the business email on the application and the account's own address.
  await expect(page.getByText(email)).toHaveCount(2);
  await expect(page.getByText('Email confirmed')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Verification documents' }).getByText(PDF.name),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page
    .getByLabel('Internal note (optional)')
    .fill('License checked against the state lookup.');
  await page.getByRole('button', { name: 'Approve dealership' }).click();
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Approved by Carza')).toBeVisible();
  await expect(page.getByText('License checked against the state lookup.')).toBeVisible();
  await page.goto('/');
  await signOutFromMenu(page);

  // --- Dealer Login → Welcome [dealership] → Dealer Dashboard.
  await dealerLogIn(page, email);
  await expect(page).toHaveURL(/\/dealer\/welcome\?d=/);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText('Your workspace is ready')).toBeVisible();
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await expect(page.getByRole('main')).toContainText(name);
});
