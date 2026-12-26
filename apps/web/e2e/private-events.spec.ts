import { expect, test, type Browser, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// Private, invite-only events (the owner, 2026-12-20): the host invites members and may share a
// private link; up to 3 guests are admins; anyone else at the address sees a locked page.

const HOST = 'buyer1@carza.test'; // Jordan Reyes
const GUEST = 'buyer2@carza.test'; // Priya Shah
const OUTSIDER = 'buyer3@carza.test'; // Marcus Lee

async function newPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  return page;
}

async function signedIn(browser: Browser, baseURL: string | undefined, email: string) {
  const page = await newPage(browser, baseURL);
  await memberSignIn(page, email);
  return page;
}

/** "2027-01-05T19:00", three days from now: a datetime-local value. */
function inThreeDays() {
  const d = new Date(Date.now() + 3 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T19:00`;
}

async function guestRow(page: Page, name: string) {
  return page.getByRole('region', { name: 'On the list' }).getByRole('listitem').filter({
    hasText: name,
  });
}

test('a host invites members to a private event; nobody else sees it', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  // Each run hosts an event, and a member hosts 5 a day at most.
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  // Four people, three of them signing in.
  test.slow();
  const title = `Garage night ${Date.now().toString(36)}`;
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(page, HOST);

  // --- Host a private event: it opens on its guest list.
  await page.goto('/events/new');
  await page.getByLabel('Event name').fill(title);
  await page.getByLabel('Starts').fill(inThreeDays());
  await page.getByLabel('Where').fill('The shop');
  await page.getByLabel('ZIP code').fill('78701');
  await page.getByRole('switch', { name: 'Private · invite only' }).click();
  await page.getByRole('button', { name: 'Publish event' }).click();
  await expect(page).toHaveURL(/\/events\/[0-9a-f-]{36}\/guests$/);
  const eventPath = new URL(page.url()).pathname.replace(/\/guests$/, '');
  await expect(page.getByRole('heading', { name: 'Guests' })).toBeVisible();

  // --- Invite Priya and make her an admin.
  await page.getByPlaceholder('Name or @username').fill('Priya');
  const result = page.getByRole('region', { name: 'Invite people' }).getByRole('listitem').filter({
    hasText: 'Priya Shah',
  });
  await result.getByRole('button', { name: 'Invite' }).click();
  await expect(result.getByText('Invited')).toBeVisible();
  const priya = await guestRow(page, 'Priya Shah');
  await priya.getByRole('button', { name: 'Manage Priya Shah' }).click();
  await page.getByRole('menuitem', { name: 'Make admin' }).click();
  await expect(priya).toContainText('Admin');

  // --- Turn on the private link.
  await page.getByRole('switch', { name: 'Private link' }).click();
  const link = page.getByText(/\/events\/[0-9a-f-]{36}\?invite=[A-Za-z0-9_-]{24}$/);
  await expect(link).toBeVisible();
  const invitePath = ((await link.textContent()) ?? '').replace(/^[^/]*/, '');

  // --- The event page: private, with Guests for the host, and no public share.
  await page.goto(eventPath);
  await expect(page.getByText('Private event · only invited people see it')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Guests' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);

  // --- Priya was told, sees the event, and (an admin) its guest list.
  const guest = await signedIn(browser, baseURL, GUEST);
  await guest.goto('/notifications');
  await guest.getByRole('link', { name: new RegExp(`invited you to ${title}`) }).click();
  await expect(guest.getByRole('heading', { name: title })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Guests' })).toBeVisible();
  await guest.getByRole('button', { name: 'RSVP' }).click();
  await expect(guest.getByRole('button', { name: 'Going' })).toBeVisible();

  // --- Someone who isn't invited gets the locked page: private, and its host, nothing else.
  const outsider = await signedIn(browser, baseURL, OUTSIDER);
  await outsider.goto(eventPath);
  await expect(outsider.getByRole('heading', { name: 'Private event' })).toBeVisible();
  await expect(outsider.getByText('Hosted by Jordan Reyes')).toBeVisible();
  await expect(outsider.getByText(title)).toHaveCount(0);
  await expect(outsider.getByRole('button', { name: 'Join event' })).toHaveCount(0);

  // --- With the private link, they can join, and then see it.
  await outsider.goto(invitePath);
  await outsider.getByRole('button', { name: 'Join event' }).click();
  await expect(outsider.getByRole('heading', { name: title })).toBeVisible();
  await expect(outsider).toHaveURL(new RegExp(`${eventPath}$`));

  // --- A visitor with the link is asked to join Carza (or, in the launch build, sign in) first, and
  // comes back to the link.
  const visitor = await newPage(browser, baseURL);
  await visitor.goto(invitePath);
  await expect(visitor.getByRole('heading', { name: 'Private event' })).toBeVisible();
  await expect(visitor.getByText(title)).toHaveCount(0);
  await expect(
    visitor
      .getByRole('main')
      .locator(`a[href$="next=${encodeURIComponent(invitePath)}"]`)
      .first(),
  ).toBeVisible();

  // --- Marcus leaves; the locked page is back.
  outsider.once('dialog', (d) => void d.accept());
  await outsider.getByRole('button', { name: 'Leave' }).click();
  await expect(outsider).toHaveURL(/\/events$/);
  await outsider.goto(eventPath);
  await expect(outsider.getByRole('heading', { name: 'Private event' })).toBeVisible();
  await Promise.all([guest, outsider, visitor].map((p) => p.context().close()));
});
