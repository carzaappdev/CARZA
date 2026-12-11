import { expect, test, type Page } from '@playwright/test';
import {
  asVisitor,
  businessLogIn,
  decide,
  expectTabs,
  memberSignIn,
  openShopReview,
  opens,
  signOutFromApplication,
} from './helpers';

// One business, several kinds (the owner, 2026-12-10): a business Carza has already approved adds a
// service shop or a parts shop under the same login and team, and Carza approves each kind by itself.
// Part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides every business
// route, so this spec skips itself there.
//
// It reads the freshly seeded local database (supabase/seed.sql), as the Performance spec does:
// Metro Auto Exchange is an approved dealership with a website and no shops; Torque House Performance
// an approved parts shop that sells no cars; CARZA Demo Motors an approved dealership with no website;
// Roadside Rescue Towing a service shop still waiting for Carza. What it leaves behind (a parts shop
// on Metro with no prices, a service application for Torque House) changes nothing the other specs
// look at.
const ADMIN = 'admin@carza.test';
const METRO = {
  name: 'Metro Auto Exchange',
  legalName: 'Metro Auto Exchange LLC',
  slug: 'metro-auto-exchange',
  owner: 'metro-owner@carza.test',
  zip: '78741',
};
const TORQUE = {
  name: 'Torque House Performance',
  owner: 'torque-owner@carza.test',
  staff: 'torque-staff@carza.test',
  zip: '78704',
  phone: '(512) 555-0171',
};
const DEALER_TABS = ['Dealer Tools', 'Marketplace', 'Community', 'News'];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Skips in the launch build, where there are no business logins. */
async function fullAppOnly(page: Page) {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The business logins are switched off in the launch build.');
}

/** Logs in at a business door and waits for the workspace. Answers with the workspace's address. */
async function toWorkspace(page: Page, area: string, email: string) {
  await businessLogIn(page, area, email);
  await expect(page).toHaveURL(/\/dealer\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

/** "More for Your Business", at the foot of a business's settings. */
const more = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'More for Your Business' }) });

/** What the shorter form never asks: Carza has the business already. */
const BUSINESS_FIELDS = [
  /Legal business name/,
  /State of registration/,
  /Business address/,
  /Business email/,
  /^Website/,
  /^Password/,
];

const tick = async (page: Page) => {
  for (const box of [/I am authorized/, /I understand CARZA will review/])
    await page.getByRole('checkbox', { name: box }).check();
};

test('a dealership adds a parts shop under the same login, and Carza approves it by itself', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.setTimeout(180_000); // two people, two reviews

  const counter = 'Metro Parts Counter';
  const shopPage = `/parts/shop/${METRO.slug}`;
  const publicly = () =>
    asVisitor(browser, baseURL, (visitor) => opens(visitor, shopPage, counter));

  // --- The owner finds it in Settings. The approved dashboard carries nothing new.
  const workspace = await toWorkspace(page, '/dealer', METRO.owner);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Add a (parts|service) shop/ })).toHaveCount(0);
  await page.goto(`${workspace}/settings`);
  await expect(more(page).getByRole('link')).toHaveText([/Add a service shop/, /Add a parts shop/]);
  await more(page)
    .getByRole('link', { name: /Add a parts shop/ })
    .click();

  // --- The shorter form: it names the business and asks nothing about it.
  await expect(page).toHaveURL(/\/parts-shop\/join\?b=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Add your parts shop.' })).toBeVisible();
  await expect(page.getByText(`This shop will be part of ${METRO.name}`)).toBeVisible();
  for (const field of BUSINESS_FIELDS) await expect(page.getByLabel(field)).toHaveCount(0);
  // It is based where the business is, unless the owner says otherwise.
  await expect(page.getByLabel('ZIP code *')).toHaveValue(METRO.zip);

  const submit = page.getByRole('button', { name: 'Request Approval' });
  await submit.click();
  await expect(page.getByText('Choose at least one kind of part.')).toBeVisible();
  await expect(page.getByText('Enter your first and last name.')).toBeVisible();
  await expect(
    page.getByText('Confirm you are authorized to apply for this business.'),
  ).toBeVisible();

  await page.getByLabel('Shop name').fill(counter);
  await page.getByRole('checkbox', { name: 'Brakes' }).check();
  await page.getByRole('checkbox', { name: 'Wheels & tires' }).check();
  await page.getByLabel('About your shop').fill('Brake kits and wheel sets for the cars we sell.');
  await page.getByLabel('Full name *').fill('Luis Ortega');
  await page.getByLabel('Job title *').fill('Owner');
  await tick(page);
  await submit.click();

  // --- It waits for Carza, as the business Carza already knows.
  await expect(page).toHaveURL(/\/parts-shop\/application\?d=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  const application = page.locator('section').filter({ hasText: 'Your application' });
  await expect(application).toContainText(counter);
  await expect(application).toContainText(METRO.legalName);
  await expect(application).toContainText('Brakes');

  // Nothing of it is public, its tools are closed, and the dashboard is what it was.
  expect(await publicly()).toBe(false);
  await page.goto(workspace);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Parts Tools' })).toHaveCount(0);
  await page.goto(`${workspace}/parts/prices`);
  await expect(page).toHaveURL(new RegExp(`${workspace}$`));
  // Settings says where it stands, and no longer offers to add one.
  await page.goto(`${workspace}/settings`);
  await expect(more(page).getByRole('link')).toHaveText([
    /Add a service shop/,
    /Parts shop.*Application pending/,
  ]);
  // One open application at a time: the Parts door shows this one, not a second form.
  await page.goto('/parts-shop/join');
  await expect(page).toHaveURL(/\/parts-shop\/application$/);

  // --- Carza's reviewer is told the business is not new, and asks for more.
  const carza = await browser.newContext({ baseURL });
  const admin = await carza.newPage();
  await admin.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(admin, ADMIN);
  await admin.goto('/account/shop-applications');
  await expect(
    admin.getByRole('main').getByRole('listitem').filter({ hasText: counter }),
  ).toContainText('Parts shop');
  await openShopReview(admin, counter);
  const business = admin.getByRole('region', { name: 'Business' });
  await expect(business).toContainText(METRO.legalName);
  await expect(business).toContainText('Dealership (Approved)');
  await decide(admin, 'Request information', 'Send request', 'Which brands do you stock?');
  await expect(admin.getByText('More information needed').first()).toBeVisible();

  // --- The owner answers with the same shorter form, and it goes back to Carza.
  await page.goto(`/parts-shop/application?d=${workspace.split('/').pop()}`);
  await expect(page.getByRole('heading', { name: 'CARZA needs more information' })).toBeVisible();
  await expect(page.getByText('Which brands do you stock?')).toBeVisible();
  await page.getByRole('link', { name: 'Update and send back' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/application\/edit\?d=/);
  for (const field of BUSINESS_FIELDS) await expect(page.getByLabel(field)).toHaveCount(0);
  await expect(page.getByLabel('Shop name')).toHaveValue(counter);
  await expect(page.getByRole('checkbox', { name: 'Brakes' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Engine' })).not.toBeChecked();
  await expect(page.getByLabel('Full name *')).toHaveValue('Luis Ortega');
  await page
    .getByLabel('About your shop')
    .fill('Brembo and EBC brake kits, Enkei wheel sets, for the cars we sell.');
  await page.getByLabel('Note for CARZA').fill('Brembo, EBC and Enkei.');
  await tick(page);
  await page.getByRole('button', { name: 'Send Back to CARZA' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/application\?d=/);
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  expect(await publicly()).toBe(false);

  // --- Carza approves the parts shop. Only now is its page public.
  await openShopReview(admin, counter);
  await expect(admin.getByText('Brembo, EBC and Enkei.').first()).toBeVisible();
  await decide(admin, 'Approve', 'Approve shop');
  await expect(admin.getByText('Parts shop approved by Carza')).toBeVisible();
  await carza.close();
  expect(await publicly()).toBe(true);
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(shopPage);
    await expect(visitor.getByText('Verified seller')).toBeVisible();
    await expect(visitor.getByText('Brembo and EBC brake kits')).toBeVisible();
    // The dealership is still the dealership, under its own name.
    await visitor.goto(`/dealers/${METRO.slug}`);
    await expect(visitor.getByRole('heading', { name: METRO.name, level: 1 })).toBeVisible();
  });

  // --- Same login, same dashboard, same four tabs: Parts Tools are simply there now.
  await page.goto(workspace);
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dealer Tools' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Parts Tools' })).toBeVisible();
  await expectTabs(page, DEALER_TABS);
  await page.goto(`${workspace}/parts/prices`);
  await expect(page.getByRole('heading', { name: 'Prices', level: 1 })).toBeVisible();
  // Nothing left to follow in Settings but the kind it still doesn't have.
  await page.goto(`${workspace}/settings`);
  await expect(more(page).getByRole('link')).toHaveText([/Add a service shop/]);
});

test('a parts shop adds a service shop from the Service door, and only its owner can', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  test.setTimeout(120_000);

  const bay = 'Torque House Install Bay';
  const panel = (on: Page) =>
    on.getByRole('heading', { name: 'Add it to a business you already run' });

  // --- Create Service Account, signed in: the owner is offered the business they already run, above
  // the form that applies as a separate one.
  const workspace = await toWorkspace(page, '/parts-shop', TORQUE.owner);
  const id = workspace.split('/').pop();
  await page.goto('/service-shop/join');
  await expect(panel(page)).toBeVisible();
  await expect(page.getByText('Or apply as a separate business:')).toBeVisible();
  await expect(page.getByLabel(/Legal business name/)).toBeVisible();
  await page.getByRole('link', { name: TORQUE.name }).click();

  // --- The shorter form, with the listing's own address and phone number.
  await expect(page).toHaveURL(new RegExp(`/service-shop/join\\?b=${id}$`));
  await expect(page.getByRole('heading', { name: 'Add your service shop.' })).toBeVisible();
  for (const field of BUSINESS_FIELDS) await expect(page.getByLabel(field)).toHaveCount(0);
  await expect(page.getByLabel('ZIP code *')).toHaveValue(TORQUE.zip);
  // The business's own number to start with; the street address only if they give one.
  await expect(page.getByLabel('Phone members can call *')).toHaveValue(TORQUE.phone);
  await expect(page.getByLabel('Street address')).toHaveValue('');
  await page.getByLabel('Shop name').fill(bay);
  await page.getByRole('checkbox', { name: /Tires & Wheels/ }).check();
  await page.getByLabel('Full name *').fill('Marcus Bell');
  await page.getByLabel('Job title *').fill('Owner');
  await tick(page);
  await page.getByRole('button', { name: 'Request Approval' }).click();

  await expect(page).toHaveURL(new RegExp(`/service-shop/application\\?d=${id}$`));
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  const application = page.locator('section').filter({ hasText: 'Your application' });
  await expect(application).toContainText(bay);
  await expect(application).toContainText('Torque House Performance LLC');
  await expect(application).toContainText('Austin, TX only');

  // --- Correcting it while it waits: the same shorter form, with what was sent.
  await page.getByRole('link', { name: 'Edit application' }).click();
  await expect(page).toHaveURL(/\/service-shop\/application\/edit\?d=/);
  for (const field of BUSINESS_FIELDS) await expect(page.getByLabel(field)).toHaveCount(0);
  await expect(page.getByLabel('Shop name')).toHaveValue(bay);
  await expect(page.getByRole('checkbox', { name: /Tires & Wheels/ })).toBeChecked();
  await page.getByLabel('Phone members can call *').fill('(512) 555-0190');
  await tick(page);
  await page.getByRole('button', { name: 'Send Back to CARZA' }).click();
  await expect(page.getByRole('heading', { name: 'Application pending' })).toBeVisible();
  await expect(application).toContainText('(512) 555-0190');

  // --- Not listed, and the parts shop is what it was: its own dashboard, its own tabs, its own number.
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(`/parts/services/tires-wheels?zip=${TORQUE.zip}`);
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(visitor.getByText(bay)).toHaveCount(0);
  });
  await page.goto(workspace);
  await expect(
    page.getByRole('heading', { name: `${TORQUE.name}’s Dashboard`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Service Tools' })).toHaveCount(0);
  await expectTabs(page, ['Parts Tools', 'Marketplace', 'Community', 'News']);
  await page.goto(`${workspace}/settings`);
  await expect(page.getByLabel('Business phone')).toHaveValue(TORQUE.phone);
  await expect(more(page).getByRole('link')).toHaveText([/Service shop.*Application pending/]);

  // --- Its staff are on the team, but adding a shop is the owner's: no offer, and the address they
  // would need leads to the ordinary form.
  await asVisitor(browser, baseURL, async (staff) => {
    await toWorkspace(staff, '/parts-shop', TORQUE.staff);
    for (const path of ['/service-shop/join', `/service-shop/join?b=${id}`]) {
      await staff.goto(path);
      await expect(staff.getByRole('heading', { name: 'List your shop.' }), path).toBeVisible();
      await expect(panel(staff), path).toHaveCount(0);
    }
  });
});

test('a business that is still waiting, or has no website, is told what comes first', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await fullAppOnly(page);
  const panel = page.getByRole('heading', { name: 'Add it to a business you already run' });

  // --- Roadside Rescue Towing is waiting for its first approval: a shop can be added afterwards.
  await businessLogIn(page, '/service-shop', 'rescue-owner@carza.test');
  await expect(page).toHaveURL(/\/service-shop\/application$/);
  await page.goto('/parts-shop/join');
  await expect(page.getByRole('heading', { name: 'List your parts.' })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('Is this for Roadside Rescue Towing?')).toBeVisible();
  await expect(page.getByText('Once CARZA approves it you can add a parts shop')).toBeVisible();
  await page.goto('/service-shop/application');
  await signOutFromApplication(page);

  // --- CARZA Demo Motors has no website: every price links to one, so that comes first.
  const workspace = await toWorkspace(page, '/dealer', 'demo-owner@carza.test');
  await page.goto(`${workspace}/settings`);
  await more(page)
    .getByRole('link', { name: /Add a parts shop/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Add your parts shop.' })).toBeVisible();
  await expect(page.getByText('Add your website first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request Approval' })).toHaveCount(0);
  await page.getByRole('link', { name: 'your business settings' }).click();
  await expect(page).toHaveURL(new RegExp(`${workspace}/settings$`));
  // A service shop needs none: that form is there.
  await more(page)
    .getByRole('link', { name: /Add a service shop/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Add your service shop.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request Approval' })).toBeVisible();
});
