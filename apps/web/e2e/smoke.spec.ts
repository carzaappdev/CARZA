import { expect, test, type Page } from '@playwright/test';

// Accounts from supabase/seed.sql. They exist only in the local stack.
const PASSWORD = 'password1234';

// The one-time cookie notice floats over the bottom of the page; mark it seen so it can't catch clicks.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Wait for content, not the URL: the client lands on / before the server redirects to /welcome.
  const composer = page.getByLabel('New post');
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await expect(composer.or(skip)).toBeVisible();
  // Seed accounts haven't done first-run setup yet; skip through it the first time.
  if (await skip.isVisible()) {
    // They were made without choosing a username, so setup offers that first.
    const username = page.getByRole('heading', { name: 'Choose your username.' });
    const interests = page.getByRole('heading', { name: 'Make Carza yours.' });
    await expect(username.or(interests)).toBeVisible();
    if (await username.isVisible()) {
      await skip.click();
      await expect(interests).toBeVisible();
    }
    await skip.click();
    await expect(page.getByRole('heading', { name: 'Choose your favorites.' })).toBeVisible();
    await skip.click();
    // The launch app asks where you drive next; the full app goes straight to the garage step.
    const where = page.getByRole('heading', { name: 'Where do you drive?' });
    const garage = page.getByRole('heading', { name: 'Your garage starts here.' });
    await expect(where.or(garage)).toBeVisible();
    if (await where.isVisible()) {
      await skip.click();
      await expect(garage).toBeVisible();
    }
    await skip.click();
    // The launch app ends on a "Start exploring" screen; the full app goes straight to the feed.
    const start = page.getByRole('button', { name: 'Start exploring' });
    await expect(start.or(composer)).toBeVisible();
    if (await start.isVisible()) await start.click();
    await expect(composer).toBeVisible();
  }
}

test('a visitor can browse the feed, reels and events', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
  await page.goto('/?feed=for-you');
  // In the feed (the full app also shows it in Trending, above).
  await expect(
    page.getByRole('article').getByText('Cars and coffee this Saturday at 8'),
  ).toBeVisible();

  await page
    .getByRole('link', { name: 'Events', exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByText('Hill Country Cruise').first()).toBeVisible();

  const reels = await page.goto('/reels');
  expect(reels?.status()).toBe(200);
});

test('signing out forgets the place picked on this phone', async ({ page, context }) => {
  const remembered = async () =>
    (await context.cookies()).find((cookie) => cookie.name === 'carza_zip')?.value;

  // A member picks a place on Events, and the phone remembers it for their next visit. (buyer2's
  // home ZIP code is in Austin, in the seed: that is where their Events start.)
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/events');
  await page.getByRole('button', { name: 'Near Austin, TX' }).click();
  await page.getByLabel('ZIP code').fill('84101');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Near Salt Lake City, UT' })).toBeVisible();
  expect(await remembered()).toBe('84101');

  // Signing out ends that: whoever opens Carza here next does not start from their place.
  await page.goto('/');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
  expect(await remembered()).toBeUndefined();
  await page.goto('/events');
  await expect(page.getByRole('button', { name: 'Everywhere · set your ZIP' })).toBeVisible();
});

test('parked pages are hidden', async ({ request }) => {
  for (const path of ['/search', '/listings', '/dealers', '/account/collections']) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('an address with a needlessly encoded letter goes to the plain one', async ({ request }) => {
  // On the live host these used to end in a server error instead of the page (or its 404).
  const events = await request.get('/%65vents', { maxRedirects: 0 });
  expect(events.status()).toBe(308);
  expect(events.headers().location).toMatch(/\/events$/);
  expect((await request.get('/%65vents?near=1')).url()).toMatch(/\/events\?near=1$/);
  // A page reached this way answers exactly as it does at its plain address: 404 while it is parked.
  const parked = await request.get('/%73earch', { maxRedirects: 0 });
  expect(parked.status()).toBe(308);
  expect((await request.get('/%73earch')).status()).toBe((await request.get('/search')).status());
});

test('signed-out visitors are sent to sign in', async ({ page }) => {
  await page.goto('/notifications');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fnotifications$/);
});

test('a member can sign in and post to the feed', async ({ page }) => {
  await signIn(page, 'buyer1@carza.test');
  const body = `Smoke test post ${Date.now()}`;
  await page.getByLabel('New post').fill(body);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText(body)).toBeVisible();
});

test('the signed-in header fits the narrowest phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, 'buyer1@carza.test');
  const paths = ['/', '/events', '/notifications'];
  // Where the Marketplace is switched on, its title is the widest thing the header shows.
  if ((await page.request.get('/search')).status() !== 404) paths.push('/search');
  for (const path of paths) {
    await page.goto(path);
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(spill, `${path} scrolls sideways at 320px`).toBeLessThanOrEqual(0);
  }
});

test('a member can RSVP to an event and change their mind', async ({ page }) => {
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/events');
  await page
    .getByRole('link', { name: /Detailing Night/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/events\/[^/]+$/);

  const rsvp = page.getByRole('button', { name: /^(RSVP|Going)$/ });
  const before = await rsvp.getAttribute('aria-pressed');
  const after = before === 'true' ? 'false' : 'true';
  await rsvp.click();
  await expect(rsvp).toHaveAttribute('aria-pressed', after);
  // Put it back so reruns start from the same state.
  await rsvp.click();
  await expect(rsvp).toHaveAttribute('aria-pressed', before ?? 'false');
});
