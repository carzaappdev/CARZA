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

  // --- The first screen: START, then sign in, join, or look first. Browse as guest goes to Community
  // (the owner's designs, 2026-12-18 to 2026-12-21), and on to the Marketplace from its tab.
  await page.goto('/');
  await page.getByRole('button', { name: 'Tap to START' }).click();
  await page.getByRole('button', { name: 'Browse as guest' }).click();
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
  const post = page
    .getByRole('main')
    .getByRole('article')
    .filter({ has: page.getByRole('link', { name: /^Open post by/ }) })
    .first();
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
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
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

/** Where the Start screen's parts are, from the top left of the screen. */
const startScreen = (page: Page) =>
  page.evaluate(() => {
    const screen = document.querySelector('[data-welcome]');
    const box = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r
        ? {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            left: Math.round(r.left),
            right: Math.round(r.right),
          }
        : null;
    };
    return {
      theme: box(screen?.querySelector('button[aria-label^="Switch"]')),
      logo: box(screen?.querySelector('h1')),
      start: box(screen?.querySelector('button[aria-label="Tap to START"]')),
      // The one that is drawn: the pinned copy is switched off on this screen.
      notice: box(
        [...document.querySelectorAll('[aria-label="Cookie notice"]')].find(
          (el) => el.getClientRects().length > 0,
        ),
      ),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

const START = (page: Page) => page.getByRole('button', { name: 'Tap to START' });

test('the Start screen is the logo, the tagline, the sun/moon and START, and nothing else, on any phone', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  // The narrowest phone, a short one (an iPhone's browser, bars showing), the design's, and a tall one.
  for (const size of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 393, height: 834 },
    { width: 430, height: 932 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/');
    const welcome = page.locator('[data-welcome]');
    await expect(START(page)).toBeVisible();
    await expect(welcome.getByRole('button')).toHaveCount(2);
    await expect(welcome.getByRole('link')).toHaveCount(0);
    await expect(welcome.getByText('CARS · CULTURE · COMMUNITY')).toBeVisible();
    const { theme, logo, start, sideways } = await startScreen(page);
    if (!theme || !logo || !start) throw new Error('The Start screen is missing a part.');
    const at = `at ${size.width}x${size.height}`;
    expect(sideways, `sideways ${at}`).toBeLessThanOrEqual(1);
    expect(theme.bottom - theme.top, `the switch's height ${at}`).toBeGreaterThanOrEqual(44);
    expect(start.bottom - start.top, `START's height ${at}`).toBeGreaterThanOrEqual(44);
    // The switch at the top right, the logo over START, all of it on screen.
    expect(theme.right, `the switch on the right ${at}`).toBeGreaterThan(size.width * 0.75);
    expect(theme.bottom, `the switch above the logo ${at}`).toBeLessThanOrEqual(logo.top);
    expect(logo.bottom, `the logo above START ${at}`).toBeLessThan(start.top);
    expect(start.bottom, `START on screen ${at}`).toBeLessThanOrEqual(size.height);
  }
});

test('START plays once, then Sign in has the email, the password and the other ways in under it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  const full = (await page.request.get('/search')).status() !== 404;
  await page.goto('/');
  // Two quick taps: one sweep (one canvas for it beside the logo's, the dial's and the cap's), one form.
  await START(page).dblclick();
  await expect(page.locator('[data-welcome]')).toHaveAttribute('data-screen', 'ignition');
  expect(await page.locator('[data-welcome] canvas').count()).toBe(4);
  const signIn = page.getByRole('dialog', { name: 'Sign in' });
  await expect(signIn).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(signIn.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(signIn.getByLabel('Email address')).toBeVisible();
  await expect(signIn.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(signIn.getByLabel('Keep me signed in')).toBeChecked();
  await expect(signIn.getByRole('button', { name: 'Join Carza' })).toBeVisible();
  // Business Login and Browse as guest are the full app's.
  await expect(signIn.getByRole('button', { name: 'Business Login', exact: true })).toHaveCount(
    full ? 1 : 0,
  );
  await expect(signIn.getByRole('button', { name: 'Browse as guest' })).toHaveCount(full ? 1 : 0);
  // The policies are at its foot, as on the sign-in pages, whichever ways in are switched on.
  await expect(signIn.getByRole('navigation', { name: 'Policies' }).getByRole('link')).toHaveText([
    'Terms',
    'Privacy',
    'Community Guidelines',
    'Image removal',
  ]);

  // Back goes home, to START; Escape does too.
  await signIn.getByRole('button', { name: 'Back to welcome' }).click();
  await expect(signIn).toBeHidden();
  await expect(START(page)).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await START(page).click();
  await expect(signIn).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(START(page)).toBeFocused();

  // It is the real sign-in: a member who signs in here lands in the app.
  await START(page).click();
  await signIn.getByLabel('Email address').fill('buyer3@carza.test');
  await signIn.getByLabel('Password', { exact: true }).fill('password1234');
  await signIn.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.locator('[data-welcome]')).toHaveCount(0);
});

test('with reduced motion START goes straight to Sign in', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(START(page)).toBeVisible();
  // Every screen the page shows after the tap, in order: Sign in, with no sweep before it.
  const screens = await page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const root = document.querySelector('[data-welcome]');
        const seen: string[] = [];
        const watch = new MutationObserver(() =>
          seen.push(root?.getAttribute('data-screen') ?? ''),
        );
        if (root) watch.observe(root, { attributes: true, attributeFilter: ['data-screen'] });
        root?.querySelector<HTMLButtonElement>('button[aria-label="Tap to START"]')?.click();
        setTimeout(() => {
          watch.disconnect();
          resolve(seen);
        }, 500);
      }),
  );
  expect(screens).toEqual(['signin']);
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
});

test('Escape during the sweep goes back to START, with nothing left of it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await page.goto('/');
  const welcome = page.locator('[data-welcome]');
  await START(page).click();
  await expect(welcome).toHaveAttribute('data-screen', 'ignition');
  await page.keyboard.press('Escape');
  await expect(welcome).toHaveAttribute('data-screen', 'welcome');
  await expect(START(page)).toBeFocused();
  await expect(welcome.locator('canvas')).toHaveCount(3);
  // Well past the sweep's length: it never finishes into Sign in.
  await page.waitForTimeout(2_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the phone’s Back steps back through the screens, and Back from the Join page lands on Join', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await START(page).click();
  const signIn = page.getByRole('dialog', { name: 'Sign in' });
  const join = page.getByRole('dialog', { name: 'Join Carza' });
  await signIn.getByRole('button', { name: 'Join Carza' }).click();
  await expect(join).toBeVisible();
  await page.goBack();
  await expect(signIn).toBeVisible();
  await expect(signIn.getByRole('button', { name: 'Join Carza' })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(START(page)).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
  // Forward opens Sign in again, without the sweep.
  await page.goForward();
  await expect(signIn).toBeVisible();

  await signIn.getByRole('button', { name: 'Join Carza' }).click();
  await join.getByLabel('Email address').fill('new.driver@example.test');
  await join.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await page.goBack();
  await expect(join).toBeVisible();
  await page.goBack();
  await expect(signIn).toBeVisible();
});

test('the sun/moon switches between light and dark, kept as Settings keeps it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
});

test('Join Carza asks for an email and opens the Join page with it filled in', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await START(page).click();
  const signIn = page.getByRole('dialog', { name: 'Sign in' });
  await signIn.getByLabel('Keep me signed in').uncheck();
  await signIn.getByLabel('Email address').fill('new.driver@example.test');
  await signIn.getByRole('button', { name: 'Join Carza' }).click();
  const join = page.getByRole('dialog', { name: 'Join Carza' });
  // The address carries across, and back again.
  await expect(join.getByLabel('Email address')).toHaveValue('new.driver@example.test');
  await join.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(signIn.getByLabel('Email address')).toHaveValue('new.driver@example.test');
  await expect(signIn.getByLabel('Keep me signed in')).not.toBeChecked();
  // That link, Back and Escape all put focus on the button that opened Join.
  await expect(signIn.getByRole('button', { name: 'Join Carza' })).toBeFocused();
  await signIn.getByRole('button', { name: 'Join Carza' }).click();
  await join.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(signIn.getByRole('button', { name: 'Join Carza' })).toBeFocused();
  await signIn.getByRole('button', { name: 'Join Carza' }).click();
  await page.keyboard.press('Escape');
  await expect(signIn.getByRole('button', { name: 'Join Carza' })).toBeFocused();
  await signIn.getByRole('button', { name: 'Join Carza' }).click();

  await join.getByLabel('Email address').fill('not-an-email');
  await join.getByRole('button', { name: 'Continue' }).click();
  await expect(join.getByRole('alert')).toHaveText('Enter a valid email address.');
  await join.getByLabel('Email address').fill('  new.driver@example.test ');
  await join.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByLabel('Email address')).toHaveValue('new.driver@example.test');
});

test('Business Login: a kind, a work email, then that kind’s login page', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/search');
  test.skip(front.status() === 404, 'The business logins are switched off in the launch build.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await START(page).click();
  const signIn = page.getByRole('dialog', { name: 'Sign in' });
  await signIn.getByLabel('Email address').fill('me@example.test');
  const open = signIn.getByRole('button', { name: 'Business Login', exact: true });
  await open.click();
  const form = page.getByRole('dialog', { name: 'Business login' });
  const kind = (name: string) => form.getByRole('button', { name, exact: true });
  await expect(form.getByRole('group', { name: 'Business type' }).getByRole('button')).toHaveText([
    'Dealer',
    'Service',
    'Parts',
  ]);
  await expect(kind('Dealer')).toHaveAttribute('aria-pressed', 'true');
  // The work email starts empty: the member's own address waits for Sign in.
  const email = form.getByLabel('Work email');
  await expect(email).toHaveValue('');

  // A wrong address is caught here, and the kind changes (by the arrow keys too) without losing
  // what was typed.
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

  // Close, or Escape, goes back to Sign in with nothing sent, the member's address still there.
  await form.getByRole('button', { name: 'Close business login' }).click();
  await expect(form).toBeHidden();
  await expect(signIn.getByLabel('Email address')).toHaveValue('me@example.test');
  await expect(open).toBeFocused();
  await open.click();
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

test('a first-time visitor’s cookie notice never sits on top of START', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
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
      await expect(page.getByRole('region', { name: 'Cookie notice' })).toBeVisible();
      const { start, notice } = await startScreen(page);
      if (!start || !notice) throw new Error('The Start screen is missing a part.');
      const at = `at ${size.width}x${size.height}`;
      expect(notice.top, `notice under START ${at}`).toBeGreaterThanOrEqual(start.bottom);
      expect(notice.bottom, `notice on screen ${at}`).toBeLessThanOrEqual(size.height);
      // Nothing is in the way: a tap on START lands on it.
      await START(page).click();
      await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});
