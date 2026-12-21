import { devices, expect, test, type Page } from '@playwright/test';
import { memberSignIn } from './helpers';

// The Marketplace (Cars, Parts, Services) and News are open to people without a Carza account (Mahdy,
// 2026-12-14), and so is Community, for 5 minutes a day (2026-12-17). They get in from the first welcome
// screen, look around, and are asked to join or sign in when they want something that needs an account.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('a visitor without an account gets from the first screen into the Marketplace and Community', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  const tabs = page.getByRole('navigation', { name: 'Main' }).last();
  const sections = page.getByRole('navigation', { name: 'Marketplace' });
  const askedToSignIn = (next: string) =>
    expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(next)}`));

  // --- The first screen: sign in, join, or look first. Browse as guest goes to Community (the owner's
  // designs, 2026-12-18 and 2026-12-20), and on to the Marketplace from its tab.
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Join Carza' })).toBeVisible();
  await page.getByRole('link', { name: 'Browse as guest' }).click();
  await expect(page).toHaveURL(/\/\?feed=for-you$/);
  await expect(page.getByRole('navigation', { name: 'Feeds' })).toBeVisible();
  await tabs.getByRole('link', { name: 'Marketplace' }).click();

  // --- Marketplace → Cars: the cars for sale, and each one opens.
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('heading', { name: 'Cars for sale', level: 1 })).toBeVisible();
  await expect(sections.getByRole('link')).toHaveText(['Cars', 'Parts', 'Services']);
  // (A dealer's car: the sample cars include private sellers', whose pages have no dealer to write to.)
  const cars = page.getByRole('main').getByRole('article').filter({ hasText: 'Dealer ·' });
  await expect(cars.first()).toBeVisible();
  await cars.first().getByRole('heading').getByRole('link').click();
  await expect(page).toHaveURL(/\/listings\/[0-9a-f-]{36}$/);
  const car = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The header's Sign in remembers this page, so signing in comes back to it.
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    `/sign-in?next=${encodeURIComponent(car)}`,
  );
  // Writing to the dealer takes an account: the button is there, and leads to sign-in and back.
  await page.getByRole('link', { name: 'Message dealer' }).first().click();
  await askedToSignIn(car);

  // --- Parts, then Services and a shop's own page.
  await page.goto('/search');
  await sections.getByRole('link', { name: 'Parts' }).click();
  await expect(page).toHaveURL(/\/parts$/);
  await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeAttached();
  await sections.getByRole('link', { name: 'Services' }).click();
  await expect(page).toHaveURL(/\/parts\/services$/);
  await expect(page.getByRole('heading', { name: 'Services', level: 1 })).toBeAttached();
  // (Straight to a sample shop's page: which shops the Services page features is not this test's.)
  await page.goto('/parts/services/shop/apex-detailing');
  await expect(page.getByRole('heading', { name: 'Apex Detailing', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Message shop' }).click();
  await askedToSignIn('/parts/services/shop/apex-detailing');

  // --- Community opens the feed itself, News part of it, with no row of sections above
  // (2026-12-18). Events is a tab of its own (2026-12-20), open to a visitor too.
  await page.goto('/search');
  await tabs.getByRole('link', { name: 'Community' }).click();
  await expect(page).toHaveURL(/\/\?feed=for-you$/);
  await expect(page.getByRole('navigation', { name: 'Community' })).toHaveCount(0);
  await expect(tabs.getByRole('link', { name: 'News' })).toHaveCount(0);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Events', exact: true }),
  ).toHaveCount(0);
  await tabs.getByRole('link', { name: 'Events' }).click();
  await expect(page).toHaveURL(/\/events$/);

  // --- The section that is the members' own says so, and offers the way in (Mahdy, 2026-12-14).
  const prompt = page.getByRole('dialog', { name: 'You need a Carza account' });
  await tabs.getByRole('link', { name: 'Profile' }).click();
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Join Carza to open Profile.');
  // Join Carza opens the Join page; Sign In is there for someone who has an account, and comes back
  // to the section they tapped.
  await expect(prompt.getByRole('link', { name: 'Join Carza' })).toHaveAttribute(
    'href',
    '/sign-up?next=%2Faccount',
  );
  await expect(prompt.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
    'href',
    '/sign-in?next=%2Faccount',
  );
  // Closing it leaves them where they were.
  await prompt.getByRole('button', { name: 'Close' }).click();
  await expect(prompt).toHaveCount(0);
  await expect(page).toHaveURL(/\/events$/);
  // The sections that are open stay plain links.
  await expect(tabs.getByRole('link', { name: 'Marketplace' })).toHaveAttribute('href', '/search');

  await tabs.getByRole('link', { name: 'Profile' }).click();
  await prompt.getByRole('link', { name: 'Join Carza' }).click();
  await expect(page).toHaveURL(/\/sign-up\?next=%2Faccount$/);
  await expect(page.getByRole('heading', { name: 'Join Carza.' })).toBeVisible();

  // The prompt is a way in, not the lock: the address itself still sends a visitor to sign in.
  await page.goto('/account/garage');
  await askedToSignIn('/account/garage');
});

test('a visitor is asked to join when they like, comment on or share a post', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'Community is open to visitors only in the full app.');

  await page.goto('/?feed=for-you');
  const post = page.getByRole('main').getByRole('article').first();
  await expect(post).toBeVisible();
  const prompt = page.getByRole('dialog', { name: 'You need a Carza account' });
  for (const [button, what] of [
    [/^Like/, 'like posts'],
    [/Reply$/, 'comment'],
    ['Share', 'share posts'],
  ] as const) {
    await post.getByRole('button', { name: button }).click();
    await expect(prompt).toContainText(`Join Carza to ${what}.`);
    // Signing in comes back to the post.
    await expect(prompt.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      /^\/sign-in\?next=%2Fp%2F[0-9a-f-]{36}$/,
    );
    await prompt.getByRole('button', { name: 'Close' }).click();
    await expect(prompt).toHaveCount(0);
  }
});

test('a visitor looks around Community for 5 minutes a day, then is asked to join', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'Community is open to visitors only in the full app.');

  // Today's look, nearly used up: one more second on Community ends it.
  await page.addInitScript(() => {
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (!sessionStorage.getItem('look-set')) {
      localStorage.setItem('carza:community-look', JSON.stringify({ day, ms: 298_000 }));
      sessionStorage.setItem('look-set', '1');
    }
  });
  const wall = page.getByRole('dialog', { name: 'Keep browsing Community' });
  const kept = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('carza:community-look') ?? 'null'));

  // The welcome screen doesn't count, and isn't covered.
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Browse as guest' })).toBeVisible();
  await page.waitForTimeout(3_000);
  expect((await kept()).ms).toBe(298_000);
  await expect(wall).toHaveCount(0);

  await page.goto('/?feed=for-you');
  await expect(wall).toBeVisible({ timeout: 10_000 });
  await expect(wall.getByRole('link', { name: 'Join Carza' })).toHaveAttribute(
    'href',
    '/sign-up?next=%2F%3Ffeed%3Dfor-you',
  );
  // The tabs still work, and the Marketplace stays open.
  const tabs = page.getByRole('navigation', { name: 'Main' }).last();
  await tabs.getByRole('link', { name: 'Marketplace' }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('heading', { name: 'Cars for sale', level: 1 })).toBeVisible();
  await expect(wall).toHaveCount(0);
  // The rest of Community's browsing is behind it for the rest of the day.
  await page.goto('/news');
  await expect(wall).toBeVisible();
  await expect(wall.getByRole('heading', { name: 'Keep browsing Community' })).toBeFocused();

  // An event someone shared stays open: it opens by its own link, and it isn't browsing.
  const events = await (await page.request.get('/events')).text();
  const shared = events.match(/href="(\/events\/[0-9a-f-]{36})"/)?.[1];
  expect(shared).toBeTruthy();
  await page.goto(shared ?? '/events');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(wall).toHaveCount(0);
  // Sharing it asks them to join, as liking or commenting on a post does.
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog', { name: 'You need a Carza account' })).toContainText(
    'Join Carza to share events.',
  );

  // A new day, a new look.
  await page.evaluate(() =>
    localStorage.setItem(
      'carza:community-look',
      JSON.stringify({ day: '2000-01-01', ms: 300_000 }),
    ),
  );
  await page.goto('/news');
  await expect(page.getByText('Updates from the Carza team.')).toBeVisible();
  await expect(wall).toHaveCount(0);
});

test('a member is never shown the visitors’ prompt', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  await memberSignIn(page, 'buyer3@carza.test');
  await page.goto('/news');
  await page
    .getByRole('navigation', { name: 'Main' })
    .last()
    .getByRole('link', { name: 'Profile' })
    .click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

/** Where the first screen's controls are, top and bottom, from the top of the screen. */
const controls = (page: Page) =>
  page.evaluate(() => {
    const screen = document.querySelector('[data-welcome]');
    const box = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
    };
    // Named the way a screen reader names them, and on this screen only (the app's own header, under
    // it, has a Sign in too).
    const named = (selector: string, name: string) =>
      [...(screen?.querySelectorAll(selector) ?? [])].find(
        (el) => (el.getAttribute('aria-label') ?? el.textContent)?.trim() === name,
      );
    return {
      business: box(named('button', 'Business Login')),
      more: box(named('button', 'More options')),
      join: box(named('a', 'Join Carza')),
      guest: box(named('a', 'Browse as guest')),
      signIn: box(named('a', 'Sign in')),
      // The one that is drawn: the pinned copy is switched off on this screen.
      notice: box(
        [...document.querySelectorAll('[aria-label="Cookie notice"]')].find(
          (el) => el.getClientRects().length > 0,
        ),
      ),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

test('the first screen keeps the design’s order, with full-size controls, on any phone', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  // The narrowest phone, a short one (an iPhone's browser, bars showing), the design's, and a tall one.
  for (const size of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 393, height: 834 },
    { width: 430, height: 932 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Browse as guest' })).toBeVisible();
    const { business, more, signIn, guest, join, sideways } = await controls(page);
    if (!business || !more || !signIn || !guest || !join)
      throw new Error('The first screen is missing a part.');
    const at = `at ${size.width}x${size.height}`;
    expect(sideways, `sideways ${at}`).toBeLessThanOrEqual(1);
    for (const [name, b] of Object.entries({ business, more, signIn, guest, join }))
      expect(b.bottom - b.top, `${name}'s height ${at}`).toBeGreaterThanOrEqual(44);
    // Business Login and More options at the top; Sign in, the large button, over Browse as guest
    // and Join Carza (the owner's swap, 2026-12-21).
    expect(Math.abs(business.top - more.top), `one top row ${at}`).toBeLessThanOrEqual(2);
    expect(signIn.top, `Sign in under the top row ${at}`).toBeGreaterThan(business.bottom);
    expect(signIn.bottom - signIn.top, `Sign in the large one ${at}`).toBeGreaterThan(
      join.bottom - join.top,
    );
    expect(guest.top, `the links under Sign in ${at}`).toBeGreaterThanOrEqual(signIn.bottom);
    expect(Math.abs(guest.top - join.top), `one row of links ${at}`).toBeLessThanOrEqual(2);
    // From the short phone up, all of it is on screen without scrolling.
    if (size.height >= 667) expect(join.bottom, `on screen ${at}`).toBeLessThanOrEqual(size.height);
  }
});

test('the first screen’s More options: Appearance (System, Light and Dark, as Settings keeps them) and Privacy', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const more = page.getByRole('button', { name: 'More options' });
  await more.click();
  const options = page.getByRole('dialog', { name: 'More options' });
  await expect(options.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  // Escape closes it, and the keyboard is back where it was.
  await page.keyboard.press('Escape');
  await expect(options).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await options.getByRole('button', { name: 'Appearance' }).click();
  const appearance = page.getByRole('dialog', { name: 'Appearance' });
  const choice = (name: string) => appearance.getByRole('button', { name, exact: true });
  await expect(appearance.getByRole('button', { name: /^(System|Light|Dark)$/ })).toHaveText([
    'System',
    'Light',
    'Dark',
  ]);
  await expect(choice('System')).toHaveAttribute('aria-pressed', 'true');
  await choice('Dark').click();
  await expect(appearance).toBeHidden();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  // Kept where Settings keeps it.
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');
  await more.click();
  await options.getByRole('button', { name: 'Appearance' }).click();
  await expect(choice('Dark')).toHaveAttribute('aria-pressed', 'true');

  // Privacy closes the sheet on its way to the policy.
  await page.keyboard.press('Escape');
  await more.click();
  await options.getByRole('link', { name: 'Privacy' }).click();
  await expect(options).toBeHidden();
  await expect(page).toHaveURL(/\/privacy$/);
});

test('the first screen’s Business login: a kind, a work email, then that kind’s login page', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The business logins are switched off in the launch build.');

  await page.goto('/');
  const open = page.getByRole('button', { name: 'Business login' });
  await open.click();
  const form = page.getByRole('dialog', { name: 'Business login' });
  const kind = (name: string) => form.getByRole('button', { name, exact: true });
  await expect(form.getByRole('group', { name: 'Business type' }).getByRole('button')).toHaveText([
    'Dealer',
    'Service',
    'Parts',
  ]);
  await expect(kind('Dealer')).toHaveAttribute('aria-pressed', 'true');

  // A wrong address is caught here, and the kind changes (by the arrow keys too) without losing
  // what was typed.
  const email = form.getByLabel('Work email');
  await email.fill('not-an-email');
  await form.getByRole('button', { name: 'Continue' }).click();
  await expect(form.getByRole('alert')).toHaveText('Enter a valid work email.');
  await email.fill('team@shop.test');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await kind('Dealer').press('ArrowRight');
  await expect(kind('Service')).toHaveAttribute('aria-pressed', 'true');
  await expect(kind('Service')).toBeFocused();
  await kind('Parts').click();
  await expect(email).toHaveValue('team@shop.test');

  // Close, or Escape, goes back with nothing sent, the keyboard back on Business Login (the header
  // is hidden while the sheet is open), and the form starts over.
  await form.getByRole('button', { name: 'Close business login' }).click();
  await expect(form).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await expect(email).toHaveValue('');
  await expect(kind('Dealer')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(open).toBeFocused();

  // Continue opens the chosen kind's login page, the address waiting there.
  await open.click();
  await kind('Parts').click();
  await email.fill('team@shop.test');
  await form.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/parts-shop\/login$/);
  await expect(page.getByLabel('Business email')).toHaveValue('team@shop.test');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
});

test('a first-time visitor’s cookie notice never sits on top of the way in', async ({
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const front = await request.get('/search');
  test.skip(front.status() === 404, 'The Marketplace is switched off in the launch build.');

  // The same phones, in a browser that has never seen Carza: the notice is showing.
  for (const size of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, viewport: size });
    const page = await context.newPage();
    try {
      await page.goto('/');
      const shown = page.getByRole('region', { name: 'Cookie notice' });
      await expect(shown).toBeVisible();
      const { guest, signIn, notice } = await controls(page);
      if (!guest || !signIn || !notice) throw new Error('The first screen is missing a part.');
      const at = `at ${size.width}x${size.height}`;
      // The notice has a place of its own in the panel, under the links, over neither. On the tall
      // phone it is on screen too.
      expect(notice.top, `notice under the links ${at}`).toBeGreaterThanOrEqual(
        Math.max(guest.bottom, signIn.bottom),
      );
      if (size.height >= 844)
        expect(notice.bottom, `notice on screen ${at}`).toBeLessThanOrEqual(size.height);
      // Nothing is in the way of the link: a tap on it lands on it.
      await page.getByRole('link', { name: 'Browse as guest' }).click();
      await expect(page).toHaveURL(/\/\?feed=for-you$/);
    } finally {
      await context.close();
    }
  }
});
