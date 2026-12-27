import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

/** Every seed account's password (local seed only). */
export const PASSWORD = 'password1234';

/**
 * Waits for the feed. A member arriving for the first time is shown first-run setup, which has
 * different steps in each build: whatever is there is skipped, so a spec works on a freshly seeded
 * database as well as a used one.
 */
export async function toFeed(page: Page) {
  const composer = page.getByLabel('New post');
  const next = page.getByRole('button', { name: /^(Skip for now|Start exploring)$/ });
  await expect(composer.or(next).first()).toBeVisible();
  // Each pass skips one step if there is one, then looks for the feed. The short limits matter: the
  // last step's button is still on screen for a moment while the feed loads, and a click aimed at it
  // must give up rather than wait for a button that is never coming back.
  await expect(async () => {
    if (await composer.isVisible()) return;
    await next.click({ timeout: 2_000 }).catch(() => undefined);
    await expect(composer).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

/** Signs a member in through the members' sign-in and waits for the feed (see toFeed). */
export async function memberSignIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await toFeed(page);
}

/** Whether `lower` starts under where `upper` ends. */
export async function isUnder(lower: Locator, upper: Locator) {
  const [a, b] = await Promise.all([lower.boundingBox(), upper.boundingBox()]);
  return !!a && !!b && a.y >= b.y + b.height;
}

/**
 * Picks a file the way a person does: the button opens the file window, and the file goes in there. A page
 * that has only just arrived opens no window until its own code is running, so the button is pressed until
 * one opens. A file put straight into the page's hidden input before then is never noticed.
 */
export async function pickFile(button: Locator, file: string) {
  await expect(async () => {
    const [picker] = await Promise.all([
      button.page().waitForEvent('filechooser', { timeout: 1_000 }),
      button.click({ timeout: 1_000 }),
    ]);
    await picker.setFiles(file);
  }).toPass({ timeout: 15_000 });
}

/** Picks a video on the reel page, before one has been picked. */
export const pickReel = (page: Page, file: string) =>
  pickFile(page.getByRole('button', { name: /^Choose a video/ }), file);

/** Posts the test clip as a reel, by whoever is signed in, and answers with the reel's own path. */
export async function postReel(page: Page, caption: string) {
  await page.goto('/reels/new');
  await pickReel(page, fileURLToPath(new URL('./fixtures/clip.webm', import.meta.url)));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Caption').fill(caption);
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname;
}

/** A photo of one plain colour, the same bytes every time, as a file someone picks. */
async function plainPhoto(page: Page, colour = '#1b4db5') {
  const base64 = await page.evaluate(async (fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 800, 600);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('no blob');
    let binary = '';
    for (const byte of new Uint8Array(await blob.arrayBuffer()))
      binary += String.fromCharCode(byte);
    return btoa(binary);
  }, colour);
  return { name: 'car.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

/** A colour of its own, so no other test's photo is a copy of this one. */
export const ownColour = () => `#${(Date.now() % 0xffffff).toString(16).padStart(6, '0')}`;

/** Puts a photo in a file input, and answers with the address anyone can open it at once it's stored. */
export async function storePhoto(page: Page, input: Locator, bucket: string, colour?: string) {
  const stored = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/storage/v1/object/upload/sign/${bucket}/`),
  );
  await input.setInputFiles(await plainPhoto(page, colour));
  const put = await stored;
  expect(put.status()).toBe(200);
  const { origin, pathname } = new URL(put.url());
  const url = `${origin}${pathname.replace('/upload/sign/', '/public/')}`;
  expect((await page.request.get(url)).ok()).toBe(true);
  return url;
}

/**
 * Posts a photo with `words` from the box on the page (the feed's, or a post's own for a reply to it), and
 * answers with the post's path and its photo's address.
 */
export async function postPhoto(page: Page, words: string, colour?: string) {
  const box = page.locator('form[data-composer]').first();
  const photoUrl = await storePhoto(
    page,
    box.locator('input[type=file][accept*="image/jpeg"]'),
    'post-photos',
    colour,
  );
  await box.getByRole('combobox').fill(words);
  await box.locator('button[type=submit]').click();
  const post = page.locator('article', { hasText: words }).first();
  await expect(post).toBeVisible();
  const href = await post.locator('a[href^="/p/"]').first().getAttribute('href');
  if (!href) throw new Error('The post has no link to its own page.');
  expect(href).toMatch(/^\/p\/[0-9a-f-]{36}$/);
  return { href, photoUrl };
}

/** Reports the post at `href` as spam. */
export async function reportPost(page: Page, href: string) {
  await page.goto(href);
  await page.locator('article').first().getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Report post' }).click();
  await page.getByRole('dialog').getByText('Spam', { exact: true }).click();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Thanks for letting us know')).toBeVisible();
}

/** As Carza's admin: removes the reported thing that has `words` in it, for everyone. */
export async function removeReported(admin: Page, words: string) {
  await admin.goto('/account/reports');
  admin.once('dialog', (dialog) => void dialog.accept());
  await admin
    .getByRole('listitem')
    .filter({ hasText: words })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(admin.getByText('Removed', { exact: true })).toBeVisible();
}

/**
 * The cars the Parts specs put in a member's garage. Enough of them that the vehicle buttons can't
 * share one row of a phone; the trim and the nickname have no spaces, so they only stay inside a
 * card by breaking mid-word. The first one added becomes the Primary vehicle.
 */
export const GARAGE_CARS = [
  { year: '2019', make: 'Subaru', model: 'WRX', trim: 'LimitedPlatinumUltimateTouringEdition' },
  { year: '2021', make: 'Mazda', model: 'MX-5 Miata' },
  {
    year: '2020',
    make: 'Toyota',
    model: 'Tacoma',
    nickname: 'OverlanderThatGoesAbsolutelyEverywhere',
  },
];

/** Adds cars until the signed-in member's garage has all of GARAGE_CARS, so reruns start the same. */
export async function fillGarage(page: Page) {
  await page.goto('/account/garage');
  const have = await page.locator('main a[href^="/garage/"]').count();
  for (const car of GARAGE_CARS.slice(have)) {
    await page.goto('/account/garage/new');
    await page.getByLabel('Year').selectOption(car.year);
    await page.getByLabel('Make').selectOption({ label: car.make });
    await page.getByLabel('Model').selectOption({ label: car.model });
    if (car.trim) await page.getByLabel('Trim').fill(car.trim);
    if (car.nickname) await page.getByLabel('Nickname').fill(car.nickname);
    await page.getByRole('button', { name: 'Add to garage' }).click();
    await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
  }
}

/** Signs out from the account menu and waits for the signed-out header. */
export async function signOutFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
}

/**
 * Signs out with the "Sign out" button of an application's status page, and waits until it has
 * happened: going somewhere else straight after the click can cut the sign-out short.
 */
export async function signOutFromApplication(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
}

/** The main tabs on screen (the bar on a phone, the header on a wide screen), by name, in order. */
export const expectTabs = (page: Page, names: string[]) =>
  expect
    .poll(() =>
      page
        .getByRole('navigation', { name: 'Main' })
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim()),
        ),
    )
    .toEqual(names);

// The local stack's mail catcher (supabase/config.toml, [local_smtp]): auth emails land here, not in an inbox.
const MAIL = 'http://127.0.0.1:54324';

/** The confirmation link Supabase emailed to `address`, as a path on this site. */
export async function confirmationPath(page: Page, address: string) {
  let path: string | null = null;
  await expect
    .poll(
      async () => {
        const found = await page.request.get(
          `${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`,
        );
        const id = ((await found.json()) as { messages: { ID: string }[] }).messages[0]?.ID;
        if (!id) return null;
        const message = (await (await page.request.get(`${MAIL}/api/v1/message/${id}`)).json()) as {
          HTML: string;
        };
        const link = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(message.HTML)?.[1];
        if (link) {
          const url = new URL(link.replaceAll('&amp;', '&'));
          path = url.pathname + url.search;
        }
        return path;
      },
      { timeout: 30_000, message: `a confirmation email for ${address}` },
    )
    .not.toBeNull();
  return path as unknown as string;
}

/** Accounts, their emails and stored files: only ever against the local stack. */
export function onlyLocally(why = 'Joining is only tested against the local stack.') {
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(!!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase), why);
}

/** Joins Carza as a new member, as far as the first step of setup. Gives back who they are. */
export async function join(page: Page) {
  const tag = randomUUID().slice(0, 13).replace('-', '_');
  const email = `joiner-${tag}@carza.test`;
  const username = `sam_${tag}`;
  await page.goto('/sign-up');
  await page.getByLabel('Display name').fill('Sam Rivera');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  return { email, username };
}

/**
 * The welcome screen's Business login (START, then Business Login under Sign in): the kind of
 * business, a work email, Continue. It lands on that kind's login page with the email filled in,
 * waiting for the password.
 */
export async function openBusinessLogin(
  page: Page,
  kind: 'Dealer' | 'Service' | 'Parts',
  email: string,
) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tap to START' }).click();
  await page.getByRole('button', { name: 'Business Login', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Business login' });
  await form.getByRole('button', { name: kind, exact: true }).click();
  await form.getByLabel('Work email').fill(email);
  await form.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Business email')).toHaveValue(email);
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
}

/** Logs in at a business door (`/dealer`, `/service-shop` or `/parts-shop`) with a seed-style password. */
export async function businessLogIn(page: Page, area: string, email: string) {
  await page.goto(`${area}/login`);
  await page.getByLabel('Business email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log In' }).click();
}

/** A visitor nobody has signed in as, in a browser of their own: what the public sees. */
export async function asVisitor<T>(
  browser: Browser,
  baseURL: string | undefined,
  look: (page: Page) => Promise<T>,
) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  try {
    return await look(page);
  } finally {
    await context.close();
  }
}

/**
 * Whether a page that may not be there opens for this person: its own heading, or "Page not found".
 * (Looked at, not asked for: these screens stream, so the address answers 200 either way.)
 */
export async function opens(page: Page, path: string, heading: string | RegExp) {
  await page.goto(path);
  const there = page.getByRole('heading', { name: heading, level: 1 });
  const gone = page.getByRole('heading', { name: 'Page not found' });
  await expect(there.or(gone)).toBeVisible();
  return there.isVisible();
}

/** Carza's admin, already signed in, opens a shop in the review queue it is in. */
export async function openShopReview(page: Page, name: string, queue = 'review') {
  await page.goto(`/account/shop-applications?q=${queue}`);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** The admin makes a decision on the shop whose review page is open. */
export async function decide(page: Page, action: string, confirm: string, message?: string) {
  await page.getByRole('button', { name: action, exact: true }).click();
  if (message) await page.getByLabel(/^Message to the shop/).fill(message);
  await page.getByRole('button', { name: confirm }).click();
}

/** How many devices Carza sends the signed-in member's alerts to. */
export async function devices(page: Page) {
  const file = (await (await page.request.get('/account/export')).json()) as { devices: unknown[] };
  return file.devices.length;
}

/**
 * Fills in the rest of the form at /image-removal, once who is shown has been chosen, and sends it. Answers
 * with the request's reference.
 */
export async function sendRemovalRequest(page: Page) {
  await page.getByLabel('Your email address').fill('sam.rivera@carza.test');
  await page.getByLabel('Your full name').fill('Sam Rivera');
  await page.getByLabel(/^I believe in good faith/).check();
  await page.getByRole('button', { name: 'Send request' }).click();
  const answer = page.getByRole('status').filter({ hasText: 'We have your request' });
  await expect(answer).toContainText('sam.rivera@carza.test');
  return (await answer.locator('strong').textContent()) ?? '';
}
