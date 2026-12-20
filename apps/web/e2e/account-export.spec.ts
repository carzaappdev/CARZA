import { expect, test, type Page } from '@playwright/test';
import { memberSignIn, signOutFromMenu } from './helpers';

// "Download your data" holds what Carza stores about the member who asks, and nothing that belongs
// to someone else: not a business's inbox for someone on its team, not everyone's reports for an admin.

const SECTIONS = [
  'account',
  'profile',
  'privateProfile',
  'posts',
  'postLikes',
  'following',
  'followers',
  'events',
  'rsvps',
  'eventInvites',
  'eventCars',
  'reels',
  'reelLikes',
  'garage',
  'garageMods',
  'partReviews',
  'collections',
  'collectionVehicles',
  'collectionVehicleModels',
  'collectionValues',
  'listings',
  'savedCars',
  'testDrives',
  'reports',
  'blocks',
  'businesses',
  'recentCarSearches',
  'cruisePositions',
  'coastalDrive',
  'devices',
  'notifications',
  'conversations',
  'messages',
];
/** The sections that are one record (or none) rather than a list. */
const SINGLE = ['account', 'profile', 'privateProfile', 'recentCarSearches', 'coastalDrive'];

type Row = Record<string, unknown>;
type Export = Record<string, unknown> & {
  account: { email: string };
  messages: Row[];
  conversations: Row[];
  reports: Row[];
  businesses: Row[];
};

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** The signed-in member's file, as the Settings link downloads it. */
async function download(page: Page) {
  const answer = await page.request.get('/account/export');
  expect(answer.status()).toBe(200);
  expect(answer.headers()['content-disposition']).toMatch(
    /^attachment; filename="carza-data-\d{4}-\d{2}-\d{2}\.json"$/,
  );
  expect(answer.headers()['cache-control']).toContain('no-store');
  return (await answer.json()) as Export;
}

test('the file has a section for everything Carza stores about a member, and needs a sign-in', async ({
  page,
}) => {
  // Signed out: sent to sign in, and no file.
  const refused = await page.request.get('/account/export');
  expect(refused.url()).toContain('/sign-in');
  expect(refused.headers()['content-disposition'] ?? '').not.toContain('attachment');

  await memberSignIn(page, 'buyer1@carza.test');
  const file = await download(page);
  expect(Object.keys(file).sort()).toEqual([...SECTIONS, 'exportedAt'].sort());
  for (const section of SECTIONS)
    if (!SINGLE.includes(section)) expect(Array.isArray(file[section]), section).toBe(true);
  expect(file.account.email).toBe('buyer1@carza.test');
  expect(file.profile).toMatchObject({ username: expect.any(String) });
  // What a device needs to be sent an alert is not in the file: only that the device is signed up.
  expect(JSON.stringify(file)).not.toMatch(/p256dh|"auth":|"endpoint":/);
});

test('a member’s messages and reports are in their own file, and in nobody else’s', async ({
  page,
}) => {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');
  test.slow(); // three sign-ins

  // A member writes to a dealership about a car, and reports a shop.
  const words = `Is this one still for sale? Asked at ${Date.now()}`;
  await memberSignIn(page, 'buyer2@carza.test');
  await page.goto('/dealers/lakeside-toyota-honda');
  await page.locator('a[href^="/listings/"]').first().click();
  await page.getByRole('button', { name: 'Message dealer' }).click();
  await page.getByLabel('Your message').fill(words);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  const conversation = /\/messages\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  await expect(page.getByText(words)).toBeVisible();

  await page.goto('/parts/services/shop/apex-detailing');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Report shop' }).click();
  await page.getByRole('radio', { name: 'False or misleading' }).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('heading', { name: 'Thanks for letting us know' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  const mine = await download(page);
  expect(mine.messages.some((m) => m.body === words)).toBe(true);
  expect(mine.conversations.map((c) => c.id)).toContain(conversation);
  // A business answers as one: its replies are in the file without who on its team wrote each.
  const me = (mine.account as unknown as Row).id;
  const withBusiness = new Set(
    mine.conversations.filter((c) => c.dealership_id || c.service_shop_id).map((c) => c.id),
  );
  for (const m of mine.messages.filter((m) => withBusiness.has(m.conversation_id)))
    expect([me, null]).toContain(m.sender_id);
  const myReports = mine.reports.filter((r) => r.target_type === 'service_shop');
  expect(myReports.length).toBeGreaterThan(0);
  await page.goto('/');
  await signOutFromMenu(page);

  // Someone on the dealership's team reads that message in Dealer Tools. It is the buyer's and the
  // business's, not theirs: their own file has their place on the team and none of the inbox.
  await memberSignIn(page, 'lakeside-owner@carza.test');
  const staff = await download(page);
  expect(staff.conversations.map((c) => c.id)).not.toContain(conversation);
  // Not by the side door either: they were notified of the message, and the notification is theirs,
  // but the buyer's name and words in it are not.
  const notified = (staff.notifications as Row[]).filter(
    (n) => (n.data as Row | null)?.conversation_id === conversation,
  );
  expect(notified.length).toBeGreaterThan(0);
  expect(JSON.stringify(staff)).not.toContain(words);
  // Nor anything else a customer wrote or was called, in any notification sent to them as the team.
  expect(JSON.stringify(staff.notifications)).not.toMatch(/"preview"|"sender_name"|"amount_cents"/);
  expect(staff.businesses).toContainEqual(expect.objectContaining({ role: 'owner' }));
  await page.goto('/');
  await signOutFromMenu(page);

  // Carza's admin can read every report. Their own file has the ones they filed.
  await memberSignIn(page, 'admin@carza.test');
  const admin = await download(page);
  const reported = new Set(admin.reports.map((r) => r.id));
  for (const report of myReports) expect(reported.has(report.id)).toBe(false);
  expect(JSON.stringify(admin)).not.toContain(words);
});
