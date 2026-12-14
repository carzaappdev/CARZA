import { expect, test, type Browser, type Page } from '@playwright/test';

// The team and dealership settings are part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1);
// the launch build hides them, so this spec skips itself there.
const PASSWORD = 'password1234';
const OWNER = 'lakeside-owner@carza.test';
const DEALERSHIP = 'Lakeside Toyota Honda';
// A member with no dealership of their own, invited here as staff.
const HIRE = { email: 'buyer3@carza.test', name: 'Marcus Lee' };
const SOMEONE_ELSE = 'buyer1@carza.test';

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser.
const photo = {
  name: 'showroom.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
};

async function newPerson(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  page.on('dialog', (dialog) => void dialog.accept());
  return { context, page };
}

async function dealerLogIn(page: Page, email: string) {
  await page.getByLabel('Business email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
}

async function ownerLogIn(page: Page) {
  await page.goto('/dealer/login');
  await dealerLogIn(page, OWNER);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  return new URL(page.url()).pathname;
}

/** Invites `email` from the Team screen and returns the one-time link it shows. */
async function invite(page: Page, email: string) {
  await page.getByLabel('Work email').fill(email);
  await page.getByRole('button', { name: 'Create Invitation' }).click();
  await expect(page.getByText(`Invitation ready for ${email}.`)).toBeVisible();
  const link = (await page.locator('form code').textContent()) ?? '';
  expect(link).toMatch(/\/dealer\/invite\/[0-9a-f]{64}$/);
  return new URL(link).pathname;
}

test('an invitation becomes a membership, a role change takes effect, and removal ends access', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const owner = await newPerson(browser);
  const front = await owner.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow(); // four people

  const base = await ownerLogIn(owner.page);
  await owner.page.goto(`${base}/team`);
  await expect(owner.page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
  const members = owner.page.locator('main section', { hasText: 'Team Members' });
  const invitations = owner.page.locator('main section', { hasText: 'Invitations' }).last();
  await expect(members).toContainText('(you)');

  // --- Invite. The link is shown once, and the open invitation is listed.
  const link = await invite(owner.page, HIRE.email);
  await expect(invitations).toContainText(HIRE.email);
  await expect(invitations).toContainText(/Staff · Expires /);

  // --- Someone who isn't logged in sees who is inviting, and only a hint of the address.
  const visitor = await newPerson(browser);
  await visitor.page.goto(link);
  await expect(visitor.page.getByRole('heading', { name: `Join ${DEALERSHIP}.` })).toBeVisible();
  await expect(visitor.page.getByText('bu***@carza.test')).toBeVisible();
  await expect(visitor.page.getByText(HIRE.email)).toHaveCount(0);
  await expect(visitor.page.getByRole('link', { name: 'Log In to Accept' })).toBeVisible();

  // --- The wrong account can't accept it.
  await visitor.page.getByRole('link', { name: 'Log In to Accept' }).click();
  await dealerLogIn(visitor.page, SOMEONE_ELSE);
  await expect(visitor.page).toHaveURL(new RegExp(`${link}$`));
  await visitor.page.getByRole('button', { name: `Join ${DEALERSHIP}` }).click();
  await expect(visitor.page.getByRole('alert').first()).toContainText(
    'can’t be accepted with this account',
  );
  await visitor.page.goto('/dealer');
  await expect(visitor.page.getByRole('heading', { name: 'Dealer Dashboard' })).toHaveCount(0);
  await visitor.context.close();

  // --- The invited person logs in from the link, joins, and lands in Dealer Tools as staff.
  const hire = await newPerson(browser);
  await hire.page.goto(link);
  await hire.page.getByRole('link', { name: 'Log In to Accept' }).click();
  await dealerLogIn(hire.page, HIRE.email);
  await hire.page.getByRole('button', { name: `Join ${DEALERSHIP}` }).click();
  await hire.page.getByRole('link', { name: 'Enter Dashboard' }).click();
  await expect(hire.page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await expect(hire.page.getByText(`${DEALERSHIP} · Staff`)).toBeVisible();
  // Staff work with cars and buyers. The team and the dealership's settings aren't theirs.
  await expect(hire.page.getByRole('link', { name: /Manage Inventory/ })).toBeVisible();
  await expect(hire.page.getByRole('link', { name: /^Team/ })).toHaveCount(0);
  await expect(hire.page.getByRole('link', { name: /Dealership Settings/ })).toHaveCount(0);
  for (const path of ['team', 'settings']) {
    await hire.page.goto(`${base}/${path}`);
    await expect(hire.page.getByRole('heading', { name: /not found/i })).toBeVisible();
  }

  // --- The link worked once. It doesn't work again, for anyone.
  await hire.page.goto(link);
  await expect(
    hire.page.getByRole('heading', { name: 'This invitation isn’t available.' }),
  ).toBeVisible();

  // --- The owner sees the new member, and makes them an admin.
  await owner.page.reload();
  await expect(invitations).not.toContainText(HIRE.email);
  const row = members.getByRole('listitem').filter({ hasText: HIRE.name });
  await expect(row.getByLabel(`Role for ${HIRE.name}`)).toHaveValue('staff');
  await row.getByLabel(`Role for ${HIRE.name}`).selectOption('admin');
  await expect(owner.page.getByText(`${HIRE.name} is now Admin.`)).toBeVisible();
  await hire.page.goto(`${base}/team`);
  await expect(hire.page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
  // An admin manages staff and admins, not the owner, and can't make an owner.
  const asAdmin = hire.page.locator('main section', { hasText: 'Team Members' });
  await expect(
    asAdmin.getByRole('listitem').filter({ hasText: 'Dana Whitfield' }).getByRole('combobox'),
  ).toHaveCount(0);
  await expect(
    asAdmin.getByRole('combobox').first().getByRole('option', { name: 'Owner' }),
  ).toHaveCount(0);

  // --- The owner removes them. Their next request finds no Dealer Tools.
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(owner.page.getByText(`${HIRE.name} was removed.`)).toBeVisible();
  await expect(members.getByRole('listitem').filter({ hasText: HIRE.name })).toHaveCount(0);
  await hire.page.goto(`${base}/inventory`);
  await expect(hire.page).not.toHaveURL(new RegExp(base));
  await expect(hire.page.getByRole('heading', { name: 'Inventory' })).toHaveCount(0);
  await hire.context.close();

  // --- An invitation that is revoked stops working.
  const second = await invite(owner.page, 'new.hire@carza.test');
  const open = invitations.getByRole('listitem').filter({ hasText: 'new.hire@carza.test' });
  await open.getByRole('button', { name: 'Revoke' }).click();
  await expect(owner.page.getByText('Invitation revoked. Its link no longer works.')).toBeVisible();
  await expect(open).toHaveCount(0);
  const late = await newPerson(browser);
  await late.page.goto(second);
  await expect(
    late.page.getByRole('heading', { name: 'This invitation isn’t available.' }),
  ).toBeVisible();
  await late.context.close();

  // --- All of it is on the dealership's record.
  await owner.page.goto(`${base}/activity`);
  const feed = owner.page.locator('main ol').last();
  for (const line of [
    'Invitation sent',
    'Invitation accepted',
    `${HIRE.name} joined the team`,
    `${HIRE.name} is now Admin`,
    `${HIRE.name} was removed from the team`,
    'Invitation revoked',
  ])
    await expect(feed).toContainText(line);
  await owner.context.close();
});

test('dealership settings reach the public page: hours, cover image, and a website only once checked', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const owner = await newPerson(browser);
  const front = await owner.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow();

  const base = await ownerLogIn(owner.page);
  await owner.page.goto(`${base}/settings`);
  await expect(owner.page.getByRole('heading', { name: 'Dealership Settings' })).toBeVisible();
  // The name is what CARZA approved: shown, not editable.
  await expect(owner.page.getByLabel('Dealership name')).toHaveJSProperty('readOnly', true);
  // The business's own email address is here for its team. Nobody else is handed it (below).
  await expect(owner.page.getByLabel('Business email')).toHaveValue('sales@lakeside.example');

  // --- Hours that don't make sense aren't saved.
  await owner.page.getByRole('checkbox', { name: 'Monday' }).check();
  await owner.page.getByLabel('Monday opens').fill('18:00');
  await owner.page.getByLabel('Monday closes').fill('09:00');
  await owner.page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(
    owner.page.getByText('The closing time must be after the opening time.'),
  ).toBeVisible();

  // --- Contact details, a new website and real hours.
  await owner.page.getByLabel('Monday opens').fill('09:00');
  await owner.page.getByLabel('Monday closes').fill('18:30');
  await owner.page.getByRole('checkbox', { name: 'Saturday' }).check();
  await owner.page.getByLabel('Saturday opens').fill('10:00');
  await owner.page.getByLabel('Saturday closes').fill('16:00');
  await owner.page.getByLabel('Business phone').fill('(512) 555-0188');
  await owner.page.getByLabel(/^Website/).fill('not a web address');
  await owner.page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(
    owner.page.getByText('Enter the full address, starting with https://'),
  ).toBeVisible();
  await owner.page.getByLabel(/^Website/).fill('https://new.lakeside.example');
  await owner.page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(owner.page.getByText('Saved. Your public page is up to date.')).toBeVisible();
  await expect(
    owner.page.getByText('Waiting for CARZA to check this link. Buyers don’t see it yet.'),
  ).toBeVisible();

  // --- A cover image, uploaded to the dealership's own folder.
  await owner.page.getByLabel('Choose a cover image').setInputFiles(photo);
  await expect(owner.page.getByText('Cover image updated.')).toBeVisible({ timeout: 20_000 });
  await expect(owner.page.getByRole('img', { name: 'Current cover image' })).toBeVisible();

  // --- A visitor sees the hours, phone and cover; not the website CARZA hasn't checked.
  const visitor = await newPerson(browser);
  await visitor.page.goto('/dealers/lakeside-toyota-honda');
  await expect(visitor.page.getByRole('heading', { name: DEALERSHIP })).toBeVisible();
  const hours = visitor.page.getByRole('region', { name: /Open now|Closed/ });
  await expect(hours).toContainText('Monday');
  await expect(hours).toContainText('9:00 AM – 6:30 PM');
  await expect(hours).toContainText('10:00 AM – 4:00 PM');
  await expect(hours).toContainText('Sunday');
  await expect(hours).toContainText(/local time \(C[SD]T\)/);
  await expect(visitor.page.getByRole('link', { name: '(512) 555-0188' })).toBeVisible();
  // The phone number is public; the email address is the team's and Carza's.
  await expect(visitor.page.getByText('sales@lakeside.example')).toHaveCount(0);
  await expect(visitor.page.getByRole('img', { name: DEALERSHIP })).toBeVisible();
  await expect(visitor.page.getByText('new.lakeside.example')).toHaveCount(0);
  const overflow = await visitor.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await visitor.context.close();

  // --- The change is on the record, for the owner and admins.
  await owner.page.goto(`${base}/activity`);
  const feed = owner.page.locator('main ol').last();
  await expect(feed).toContainText('Dealership details changed');
  await expect(feed).toContainText(/opening hours/);

  // --- Removing the cover takes it off the public page.
  await owner.page.goto(`${base}/settings`);
  await owner.page.getByRole('button', { name: 'Remove' }).first().click();
  await expect(owner.page.getByText('Cover image removed.')).toBeVisible();
  await expect(owner.page.getByText('No cover image yet')).toBeVisible();
  await owner.context.close();
});
