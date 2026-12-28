import { expect, test, type Browser } from '@playwright/test';
import {
  memberSignIn,
  onlyLocally,
  ownColour,
  postPhoto,
  removeReported,
  reportPost,
  sendRemovalRequest,
  storePhoto,
} from './helpers';

// Anyone can ask Carza to take down an intimate image of them that was shared without their consent,
// and an admin takes it down from the request, with its identical copies.

const seenNotice = () => localStorage.setItem('carza:cookie-notice', 'ok');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally('Files are only stored on the local stack.');
  await page.addInitScript(seenNotice);
});

/** Someone else, signed in on a browser of their own. */
async function signedIn(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript(seenNotice);
  await memberSignIn(page, `${name}@carza.test`);
  return page;
}

test('someone without an account sends a request, and Carza can close it and leave the picture up', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto('/privacy');
  await page
    .getByRole('navigation', { name: 'Policies' })
    .getByRole('link', { name: 'Image removal' })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ask us to take down an intimate image' }),
  ).toBeVisible();

  // An empty form says what is missing, and goes nowhere.
  await page.getByRole('button', { name: 'Send request' }).click();
  for (const missing of [
    'Choose who is shown.',
    /^Tell us where it is/,
    'Enter your full name.',
    'Confirm this to send your request.',
  ])
    await expect(page.getByText(missing)).toBeVisible();

  const member = await signedIn(browser, 'buyer3');
  const { photoUrl } = await postPhoto(member, `Nobody is in this one ${Date.now()}`);
  await member.context().close();
  await page.getByLabel(/^Someone I’m acting for/).check();
  await page.getByLabel('Where is it on Carza?').fill(`This photo of @someone: ${photoUrl}`);
  const reference = await sendRemovalRequest(page);
  expect(reference).toMatch(/^[0-9A-F]{8}$/);

  // It isn't what the page is for: closed with a word about why, and nothing is taken down.
  const admin = await signedIn(browser, 'admin');
  await admin.goto('/account/reports');
  const card = admin.getByRole('listitem').filter({ hasText: reference });
  await card.getByLabel('Close the request').fill('Nobody is in it.');
  await card.getByRole('button', { name: 'Not taken down' }).click();
  await expect(admin.getByText('Request closed')).toBeVisible();
  await admin.getByText(/^Closed \(/).click();
  await expect(card).toContainText('Not taken down');
  expect((await page.request.get(photoUrl)).ok()).toBe(true);
  await admin.context().close();
});

test('Carza sees what goes, takes the image down with its copies, and closes the request', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const words = `Check for image removal ${Date.now()}`;
  const colour = ownColour();

  // A member shares the same photo in two posts and as their banner.
  await memberSignIn(page, 'buyer3@carza.test');
  const first = await postPhoto(page, words, colour);
  const second = await postPhoto(page, `${words}, once more`, colour);
  await page.goto('/account/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  const banner = profile.locator('input[type=file]').first();
  const bannerUrl = await storePhoto(page, banner, 'avatars', colour);
  await profile.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  const username = new URL(page.url()).pathname.replace('/u/', '');

  // Someone replies with a photo of their own and reports the first post. The report sheet leads to the
  // page too, with the post's link filled in.
  const person = await signedIn(browser, 'buyer2');
  await person.goto(first.href);
  const reply = await postPhoto(person, 'With a photo of its own', '#b54d1b');
  await reportPost(person, first.href);
  await person.goto(first.href);
  const post = person.locator('article', { hasText: words }).first();
  await post.getByRole('button', { name: 'More' }).click();
  await person.getByRole('menuitem', { name: 'Report post' }).click();
  await person.getByRole('dialog').getByText('Harassment, hate or nudity').click();
  await person.getByRole('link', { name: 'Ask us to take it down' }).click();
  await expect(person.getByLabel('Where is it on Carza?')).toHaveValue(
    new RegExp(`^https?://[^/]+${first.href}$`),
  );
  await person.getByLabel('Me', { exact: true }).check();
  const reference = await sendRemovalRequest(person);
  await person.context().close();

  // Carza's admin is told, and finds the request with the time left for it.
  const admin = await signedIn(browser, 'admin');
  await admin.goto('/notifications');
  await admin
    .getByText(/^Someone asked CARZA to take down an intimate image/)
    .first()
    .click();
  await expect(admin).toHaveURL(/\/account\/reports$/);
  const card = admin.getByRole('listitem').filter({ hasText: reference });
  await expect(card).toContainText('47 h left');
  await expect(card).toContainText('From Sam Rivera, the person shown.');
  // The report about the same post leaves taking it down to the request.
  const report = admin
    .getByRole('listitem')
    .filter({ hasText: 'There is an image removal request about this.' })
    .filter({ hasText: words });
  await expect(report.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await expect(report.getByRole('button', { name: 'Remove' })).toHaveCount(0);

  // Everything that would go is named first, and nothing has gone yet.
  const look = card.getByRole('button', { name: 'See what goes' });
  const going = card.getByRole('group', { name: 'This goes, for everyone' });
  await look.click();
  await expect(going.getByRole('checkbox')).toHaveCount(4);
  await expect(going.getByLabel('Post', { exact: true })).toBeChecked();
  await expect(going.getByLabel('Post · reply with a photo')).toBeChecked();
  await expect(
    going.getByLabel(`@${username}’s picture and banner · identical copy`),
  ).toBeChecked();
  expect((await page.request.get(first.photoUrl)).ok()).toBe(true);

  // Until then it can't be closed as down, and the card says what to do first.
  await card.getByRole('button', { name: 'It’s down' }).click();
  await expect(card.getByText(/^Take down everything the request names/)).toBeVisible();

  // What the admin unticks stays up. The rest goes, and its photo leaves public reach.
  await going.getByLabel('Post · identical copy').uncheck();
  await going.getByRole('button', { name: 'Take down' }).click();
  await expect(admin.getByText('Down for everyone')).toBeVisible();
  await expect(going).toHaveCount(0);
  for (const url of [first.photoUrl, reply.photoUrl, bannerUrl])
    await expect.poll(async () => (await page.request.get(url)).ok()).toBe(false);
  expect((await page.request.get(second.photoUrl)).ok()).toBe(true);
  await page.goto('/account/settings');
  await expect(profile.getByRole('button', { name: 'Add a banner' })).toBeVisible();
  await page.goto(first.href);
  await expect(page.locator('article', { hasText: words })).toHaveCount(0);

  // The other post goes by its own address. Looking for what is gone, or isn't Carza's, says so.
  const where = card.getByLabel('Take down');
  await where.fill(second.href);
  await look.click();
  await expect(going.getByRole('checkbox')).toHaveCount(1);
  await going.getByRole('button', { name: 'Take down' }).click();
  await expect.poll(async () => (await page.request.get(second.photoUrl)).ok()).toBe(false);
  await expect(going).toHaveCount(0);
  await look.click();
  await expect(admin.getByText('Nothing is there. It may be down already.')).toBeVisible();
  await where.fill(`https://forum.example.org${second.href}`);
  await look.click();
  await expect(admin.getByText('That isn’t the address of something on Carza.')).toBeVisible();

  await card.getByRole('button', { name: 'Not taken down' }).click();
  await expect(admin.getByText('Say why nothing was removed.')).toBeVisible();
  await card.getByLabel('Close the request').fill('Taken down. Wrote to them.');
  await card.getByRole('button', { name: 'It’s down' }).click();
  await expect(admin.getByText('Request closed')).toBeVisible();
  await admin.getByText(/^Closed \(/).click();
  await expect(admin.getByRole('listitem').filter({ hasText: reference })).toContainText(
    'Taken down. Wrote to them.',
  );
  await admin.context().close();
});

test('an image that a report took down is looked for too, and kept when a request says under 18', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const words = `Check for image removal after a report ${Date.now()}`;
  const colour = ownColour();
  await memberSignIn(page, 'buyer3@carza.test');
  const first = await postPhoto(page, words, colour);
  const second = await postPhoto(page, `${words}, once more`, colour);

  // Carza removes the first post from a report. The other one, with the same photo, stays up.
  const person = await signedIn(browser, 'buyer2');
  await reportPost(person, first.href);
  const admin = await signedIn(browser, 'admin');
  await removeReported(admin, words);
  await expect.poll(async () => (await page.request.get(first.photoUrl)).ok()).toBe(false);
  expect((await page.request.get(second.photoUrl)).ok()).toBe(true);

  // Then two people ask for the image to be taken down, and only the second says how old they were.
  const ask = async (minor: boolean) => {
    await person.goto(`/image-removal?where=${first.href}`);
    await person.getByLabel('Me', { exact: true }).check();
    if (minor) await person.getByLabel('The person shown was under 18').check();
    return sendRemovalRequest(person);
  };
  const reference = await ask(false);
  await ask(true);
  await person.context().close();

  // What the report held is on the list, with the copy that is left. Both go.
  await admin.goto('/account/reports');
  const card = admin.getByRole('listitem').filter({ hasText: reference });
  await expect(card).toContainText(
    'The person shown was under 18, says another request about this.',
  );
  await card.getByRole('button', { name: 'See what goes' }).click();
  const going = card.getByRole('group', { name: 'This goes, for everyone' });
  await expect(going.getByLabel('Post · down already, from a report')).toBeChecked();
  await expect(going.getByLabel('Post · identical copy')).toBeChecked();
  await going.getByRole('button', { name: 'Take down' }).click();
  await expect.poll(async () => (await page.request.get(second.photoUrl)).ok()).toBe(false);
  await expect(going).toHaveCount(0);

  // Closed without a word about the age, it is kept on record as what the other request says.
  await card.getByRole('button', { name: 'It’s down' }).click();
  await expect(admin.getByText('Request closed')).toBeVisible();
  await admin.getByText(/^Closed \(/).click();
  await expect(admin.getByRole('listitem').filter({ hasText: reference })).toContainText(
    'Under 18',
  );
  await admin.context().close();
});
