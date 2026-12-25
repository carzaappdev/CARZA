import { expect, test, type Page } from '@playwright/test';
import { memberSignIn, onlyLocally, postPhoto, storePhoto } from './helpers';

// Anyone can ask Carza to take down an intimate image of them that was shared without their consent,
// and an admin takes it down from the request, with its identical copies.

const seenNotice = () => localStorage.setItem('carza:cookie-notice', 'ok');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally();
  await page.addInitScript(seenNotice);
});

/** The rest of the form, once who is shown has been chosen, and the reference it answers with. */
async function send(page: Page) {
  await page.getByLabel('Your email address').fill('sam.rivera@carza.test');
  await page.getByLabel('Your full name').fill('Sam Rivera');
  await page.getByLabel(/^I believe in good faith/).check();
  await page.getByRole('button', { name: 'Send request' }).click();
  const answer = page.getByRole('status').filter({ hasText: 'We have your request' });
  await expect(answer).toContainText('sam.rivera@carza.test');
  return (await answer.locator('strong').textContent()) ?? '';
}

test('someone without an account asks for an intimate image to be taken down', async ({ page }) => {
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

  await page.getByLabel(/^Someone I’m acting for/).check();
  await page.getByLabel('Where is it on Carza?').fill('The last photo of @someone');
  expect(await send(page)).toMatch(/^[0-9A-F]{8}$/);
});

test('Carza takes the image down with its copies, and closes the request', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const words = `Check for image removal ${Date.now()}`;

  // A member shares the same photo in two posts and as their banner.
  await memberSignIn(page, 'buyer3@carza.test');
  const first = await postPhoto(page, words);
  const second = await postPhoto(page, `${words}, once more`);
  await page.goto('/account/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  const bannerUrl = await storePhoto(page, profile.locator('input[type=file]').first(), 'avatars');
  await profile.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  const profilePath = new URL(page.url()).pathname;

  // The report sheet leads to the page, with the post's link filled in.
  const personContext = await browser.newContext();
  const person = await personContext.newPage();
  await person.addInitScript(seenNotice);
  await memberSignIn(person, 'buyer2@carza.test');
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
  const reference = await send(person);
  await personContext.close();

  // Carza's admin is told, and finds the request with the time left for it.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.addInitScript(seenNotice);
  admin.on('dialog', (dialog) => void dialog.accept());
  await memberSignIn(admin, 'admin@carza.test');
  await admin.goto('/notifications');
  await admin
    .getByText(/^Someone asked CARZA to take down an intimate image/)
    .first()
    .click();
  await expect(admin).toHaveURL(/\/account\/reports$/);
  const card = admin.getByRole('listitem').filter({ hasText: reference });
  await expect(card).toContainText('47 h left');
  await expect(card).toContainText('From Sam Rivera, the person shown.');

  // The post goes, and the photo leaves public reach wherever it was.
  await card.getByRole('button', { name: 'Take down' }).click();
  await expect(admin.getByText('Down for everyone, with any identical copies')).toBeVisible();
  for (const url of [first.photoUrl, second.photoUrl, bannerUrl])
    await expect.poll(async () => (await page.request.get(url)).ok()).toBe(false);
  await page.goto(first.href);
  await expect(page.locator('article', { hasText: words })).toHaveCount(0);

  // The profile still points at a banner that is gone, until it is taken off by the profile's address.
  const where = card.getByLabel('Take down');
  await where.fill(profilePath);
  await card.getByRole('button', { name: 'Take down' }).click();
  await expect(async () => {
    await page.goto('/account/settings');
    await expect(profile.getByRole('button', { name: 'Add a banner' })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
  await where.fill('/listings/1');
  await card.getByRole('button', { name: 'Take down' }).click();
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
  await adminContext.close();
});
