import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { memberSignIn, postReel } from './helpers';

// "Allow users to send posts to people they follow" (Mahdy, 2026-12-22): the paper plane under a post,
// and Share on a reel and an event, open a sheet with the people you follow. What is sent arrives in
// Messages. In the seed Jordan (buyer1) follows Priya (buyer2) and Marcus (buyer3), and Sam
// (volt-staff) follows nobody. Visitors are asked to join instead: guest-browsing.spec.ts.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** Opens the sheet with this Share button. */
async function openSheet(page: Page, share: Locator) {
  await share.click();
  const sheet = page.getByRole('dialog', { name: 'Send to' });
  await expect(sheet).toBeVisible();
  return sheet;
}

test('a member sends a post, a reel and an event to people they follow, who open them in Messages', async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow(); // an upload, and two people
  page.on('dialog', (dialog) => void dialog.accept());
  await memberSignIn(page, 'buyer1@carza.test');

  // --- A post by someone Jordan doesn't follow, to two people, with a note.
  const words = 'Detailing tip: clay bar before you wax.';
  const post = page.getByRole('main').getByRole('article').filter({ hasText: words });
  let sheet = await openSheet(page, post.getByRole('button', { name: 'Share' }));
  const people = sheet.getByRole('list', { name: 'People you follow' }).getByRole('checkbox');
  await expect(people).toHaveCount(2);
  await expect(sheet.getByRole('button', { name: /^Send/ })).toHaveCount(0);
  await sheet.getByPlaceholder('Search').fill('@buyer2');
  await expect(people).toHaveCount(1);
  await sheet.getByRole('checkbox', { name: 'Priya Shah' }).check();
  await sheet.getByPlaceholder('Search').fill('nobody at all');
  await expect(sheet.getByText('Nobody you follow matches “nobody at all”.')).toBeVisible();
  await sheet.getByPlaceholder('Search').fill('');
  await sheet.getByRole('checkbox', { name: 'Marcus Lee' }).check();
  const note = `Try this ${Date.now()}`;
  await sheet.getByLabel('Message').fill(note);
  await sheet.getByRole('button', { name: 'Send to 2' }).click();
  await expect(page.getByText('Sent to 2 people')).toBeVisible();
  await expect(sheet).toHaveCount(0);

  // --- Priya finds it in her messages, and opens the post from there.
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  try {
    const priya = await context.newPage();
    await priya.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await memberSignIn(priya, 'buyer2@carza.test');
    await priya.goto('/messages');
    const fromJordan = priya.getByRole('link', { name: /Jordan Reyes/ });
    await expect(fromJordan).toContainText(note);
    await fromJordan.click();
    const thread = priya.getByRole('list', { name: 'Conversation with Jordan Reyes' });
    await expect(thread.getByRole('listitem').filter({ hasText: note })).toContainText(words);
    await thread
      .getByRole('link', { name: new RegExp(words) })
      .last()
      .click();
    await expect(priya).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(priya.getByRole('main')).toContainText(words);
    await priya.goBack();
    await expect(thread).toBeVisible();

    // --- A reel, from the reel player and with no note, arrives while she has the thread open.
    const caption = `Sent reel ${Date.now()}`;
    const reel = await postReel(page, caption);
    sheet = await openSheet(page, page.getByRole('button', { name: 'Share' }).first());
    await sheet.getByRole('checkbox', { name: 'Priya Shah' }).check();
    await sheet.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Sent to Priya Shah')).toBeVisible();
    const card = thread.getByRole('link', { name: new RegExp(caption) });
    await expect(card).toHaveAttribute('href', reel);

    // --- An event, from its page.
    await page.goto('/events');
    await page.getByRole('link', { name: /Hill Country Cruise/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hill Country Cruise');
    sheet = await openSheet(page, page.getByRole('button', { name: 'Share' }));
    await sheet.getByRole('checkbox', { name: 'Priya Shah' }).check();
    await sheet.getByRole('button', { name: 'Send', exact: true }).click();
    const event = thread.getByRole('link', { name: /Hill Country Cruise/ }).last();
    await expect(event).toHaveAttribute('href', new URL(page.url()).pathname);
    await priya.goto('/messages');
    await expect(fromJordan).toContainText('Sent you an event');
    await page.goto('/messages');
    await expect(page.getByRole('link', { name: /Priya Shah/ })).toContainText('You sent an event');

    // --- Once the reel is deleted, the message stays and says so.
    await page.goto(reel);
    await page.getByRole('button', { name: 'More' }).first().click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByText('Reel deleted')).toBeVisible();
    await priya.setViewportSize({ width: 412, height: 560 }); // shorter than the thread
    await fromJordan.click();
    await expect(thread.getByText('This reel isn’t available.').last()).toBeVisible();
    // The thread opens at its newest message.
    await expect(event).toBeInViewport({ ratio: 1 });
    await expect(card).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('the link is in the sheet too, for a member who follows nobody yet', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await memberSignIn(page, 'volt-staff@carza.test');
  const post = page.getByRole('main').getByRole('article').first();
  const sheet = await openSheet(page, post.getByRole('button', { name: 'Share' }));
  await expect(sheet.getByText(/^You don’t follow anyone yet/)).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Find people' })).toHaveAttribute(
    'href',
    '/explore',
  );
  await sheet.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^https?:\/\/[^/]+\/(p|reels)\/[0-9a-f-]{36}$/,
  );
});
