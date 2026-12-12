import { expect, test, type Page } from '@playwright/test';
import { asVisitor, memberSignIn } from './helpers';

// A member's own banner: picked in Settings, stored in the local stack's real Storage, shown across
// the top of their profile.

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

/** The picture in the banner at the top of a profile, if there is one. */
const bannerOf = (page: Page) =>
  page
    .locator('div', { has: page.getByText('CARZA / COMMUNITY', { exact: true }) })
    .last()
    .locator('img');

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
  await expect(profile.getByRole('button', { name: 'Change banner' })).toBeVisible();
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
  // The way to change it is on the member's own banner, and on nobody else's view of it.
  await expect(page.getByRole('link', { name: 'Change banner' })).toHaveAttribute(
    'href',
    '/account/settings',
  );
  const profilePath = new URL(page.url()).pathname;
  await asVisitor(browser, baseURL, async (visitor) => {
    await visitor.goto(profilePath);
    await expect(bannerOf(visitor)).toHaveAttribute('src', /%2Favatars%2F/);
    await expect(visitor.getByRole('link', { name: /banner/ })).toHaveCount(0);
  });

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
