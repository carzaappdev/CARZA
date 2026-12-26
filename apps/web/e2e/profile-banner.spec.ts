import { expect, test, type Page } from '@playwright/test';
import { asVisitor, memberSignIn } from './helpers';

// A member's own banner: picked in Settings, stored in the local stack's real Storage, moved and
// zoomed where it is shown, and seen that way across the top of their profile.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  // This test stores a real file. Where the Supabase address is known, it has to be the local stack's.
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Uploads are only tested against the local stack.',
  );
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

/** The banner at the top of a profile or of the Settings form. */
const bannerBox = (page: Page) =>
  page.locator('div', { has: page.getByText('CARZA / COMMUNITY', { exact: true }) }).last();
/** The picture in it, if there is one. */
const bannerOf = (page: Page) => bannerBox(page).locator('img');
/** How the picture sits in the banner: the point at its centre, and the zoom. */
const framing = (page: Page) =>
  bannerOf(page).evaluate((img: HTMLImageElement) => [
    img.style.objectPosition,
    img.style.transform,
  ]);

test('a member puts a banner on their profile, and can take it off again', async ({
  page,
  browser,
  baseURL,
}) => {
  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/account/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  const add = profile.getByRole('button', { name: 'Add a banner' });
  const remove = profile.getByRole('button', { name: 'Remove banner' });
  const save = profile.getByRole('button', { name: 'Save', exact: true });
  // A run that stopped half-way may have left a banner up: start from none.
  await expect(add.or(remove).first()).toBeVisible();
  if (await remove.isVisible()) {
    await remove.click();
    await save.click();
    await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
    await page.goto('/account/settings');
  }
  await expect(add).toBeVisible();

  // A wide photo, as a phone would hand it over.
  const photo = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3000;
      canvas.height = 1200;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#b5121b';
      ctx.fillRect(0, 0, 3000, 1200);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(400, 300, 900, 500);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      let binary = '';
      for (const byte of new Uint8Array(await blob.arrayBuffer()))
        binary += String.fromCharCode(byte);
      return btoa(binary);
    }),
    'base64',
  );
  const uploaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes('/storage/v1/object/upload/sign/avatars/'),
  );
  // The banner's picker is the first of the form's two (the profile photo's is the other).
  await profile
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: photo });
  expect((await uploaded).status()).toBe(200);
  const change = profile.getByRole('button', { name: 'Change banner' });
  await expect(change).toBeVisible();

  // It starts centred. Zooming and dragging happen on the banner itself, as in the garage.
  const zoom = profile.getByLabel('Zoom');
  const reset = profile.getByRole('button', { name: 'Reset' });
  expect(await framing(page)).toEqual(['50% 50%', 'scale(1)']);
  await expect(reset).toBeDisabled();
  await zoom.fill('2');
  const box = await bannerBox(page).boundingBox();
  if (!box) throw new Error('no banner on screen');
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 15, { steps: 3 });
  await page.mouse.move(from.x + 60, from.y + 30, { steps: 3 });
  await page.mouse.up();
  // The framing moved with the drag: 60 px right and 30 px down, at twice the size.
  const x = (50 - (60 / (box.width * 2)) * 100).toFixed(2);
  const y = (50 - (30 / (box.height * 2)) * 100).toFixed(2);
  const framed = [`${x}% ${y}%`, 'scale(2)'];
  expect(await framing(page)).toEqual(framed);
  // The button on the banner is still a button: pressing it opens the picker, and moves nothing.
  const picker = page.waitForEvent('filechooser');
  await change.click();
  await picker;
  expect(await framing(page)).toEqual(framed);
  await save.click();

  // On the profile, for anyone to see: the picture is the one that was stored, at 1600 px wide.
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  const banner = bannerOf(page);
  await expect(banner).toHaveAttribute('src', /%2Favatars%2F/);
  await expect
    .poll(() => banner.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  const stored =
    new URL((await banner.getAttribute('src')) ?? '', page.url()).searchParams.get('url') ?? '';
  const size = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    return [bitmap.width, bitmap.height];
  }, stored);
  expect(size).toEqual([1600, 640]);
  // Framed the way it was left, and the stored photo itself is whole (above).
  expect(await framing(page)).toEqual(framed);
  // The way to change it is on the member's own banner, and on nobody else's view of it.
  await expect(page.getByRole('link', { name: 'Change banner' })).toHaveAttribute(
    'href',
    '/account/settings',
  );
  const profilePath = new URL(page.url()).pathname;
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(profilePath);
    await expect(bannerOf(visitor)).toHaveAttribute('src', /%2Favatars%2F/);
    expect(await framing(visitor)).toEqual(framed);
    await expect(visitor.getByRole('link', { name: /banner/ })).toHaveCount(0);
  });

  // Settings opens on the saved framing; Reset puts the photo back in the middle.
  await page.goto('/account/settings');
  await expect(zoom).toHaveValue('2');
  expect(await framing(page)).toEqual(framed);
  await reset.click();
  expect(await framing(page)).toEqual(['50% 50%', 'scale(1)']);
  await save.click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  expect(await framing(page)).toEqual(['50% 50%', 'scale(1)']);

  // Taken off again, the profile is back to the plain backdrop and the file is gone from Storage.
  await page.goto('/account/settings');
  await remove.click();
  // The keyboard is handed to the button that stays.
  await expect(add).toBeFocused();
  await save.click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  await expect(bannerOf(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add a banner' })).toBeVisible();
  await expect
    .poll(async () => (await page.request.get(stored)).status())
    .toBeGreaterThanOrEqual(400);
});
