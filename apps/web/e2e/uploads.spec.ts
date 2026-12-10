import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// Uploads, against the local stack's real Storage. A reel can be 1 GB and 3 minutes (50 MB and 60 seconds
// before), so big files go up a piece at a time and carry on after a dropped connection; photos are saved
// at 2560 px on their long edge (1600 before).

const PASSWORD = 'password1234';
const MB = 1024 * 1024;
/** The piece size Storage takes: lib/upload.ts sends anything bigger in pieces of this. */
const PIECE = 6 * MB;
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Seed accounts haven't done first-run setup; skip through whatever of it is there.
  const composer = page.getByLabel('New post');
  const next = page.getByRole('button', { name: /^(Skip for now|Start exploring)$/ });
  await expect(composer.or(next).first()).toBeVisible();
  await expect(async () => {
    if (await composer.isVisible()) return;
    await next.click({ timeout: 2_000 }).catch(() => undefined);
    await expect(composer).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

/**
 * A real two-second clip (fixtures/clip.webm, 20 KB) made `bytes` long with padding every player skips
 * (an EBML Void element: its id, an 8-byte length, then zeros). Written to a temporary file, because a
 * picked file over 50 MB has to come from disk.
 */
function clipOf(bytes: number) {
  const clip = readFileSync(fixture('clip.webm'));
  const padding = Buffer.alloc(bytes - clip.length);
  padding[0] = 0xec;
  padding[1] = 0x01;
  padding.writeUIntBE(padding.length - 9, 3, 6);
  const path = join(mkdtempSync(join(tmpdir(), 'carza-reel-')), 'clip.webm');
  writeFileSync(path, Buffer.concat([clip, padding]));
  return path;
}

/** The offsets of the pieces the page sends, in the order it sends them. */
function watchPieces(page: Page) {
  const offsets: number[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/upload/resumable/sign/')) {
      offsets.push(Number(request.headers()['upload-offset']));
    }
  });
  return offsets;
}

/** How big Storage says the reel on this page is. */
async function storedBytes(page: Page) {
  const src = await page.locator('video').first().getAttribute('src');
  const head = await page.request.head(src ?? '');
  expect(head.status()).toBe(200);
  return Number(head.headers()['content-length']);
}

test('a reel bigger than the old 50 MB cap uploads a piece at a time, and posts', async ({
  page,
}) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  await expect(page.getByText('Up to 3 minutes and 1 GB.')).toBeVisible();
  const pieces = watchPieces(page);

  // 60 MB: refused outright before ("That video is over 50 MB").
  await page.locator('input[type=file]').setInputFiles(clipOf(60 * MB));
  await expect(page.getByRole('progressbar', { name: 'Video upload' })).toBeVisible();
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 90_000 });
  // Ten pieces, each starting where the one before ended.
  expect(pieces).toEqual(Array.from({ length: 10 }, (_, i) => i * PIECE));

  await page.getByLabel('Caption').fill('Sixty megabytes of cold start');
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Sixty megabytes of cold start')).toBeVisible();
  // All of it arrived, and plays: Storage has the whole file, and the player reads its two seconds.
  expect(await storedBytes(page)).toBe(60 * MB);
  await expect
    .poll(() =>
      page
        .locator('video')
        .first()
        .evaluate((v: HTMLVideoElement) => v.duration),
    )
    .toBeCloseTo(2, 1);
});

test('a big upload carries on from where it got to when the connection drops', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  const pieces = watchPieces(page);

  // The second piece never gets through the first time, as when a phone changes network mid-upload.
  let dropped = false;
  await page.route('**/upload/resumable/sign/**', async (route) => {
    const request = route.request();
    if (!dropped && request.method() === 'PATCH' && request.headers()['upload-offset'] !== '0') {
      dropped = true;
      return route.abort('connectionreset');
    }
    return route.continue();
  });

  await page.locator('input[type=file]').setInputFiles(clipOf(13 * MB));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 90_000 });
  // The dropped piece was sent again from the same place; nothing started over.
  expect(dropped).toBe(true);
  expect(pieces).toEqual([0, PIECE, PIECE, 2 * PIECE]);

  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  expect(await storedBytes(page)).toBe(13 * MB);
});

test('a 90-second reel posts: the old limit was a minute', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  await page.locator('input[type=file]').setInputFiles(fixture('ninety-seconds.webm'));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  // The page checks the length, the server action checks it again, and so does the database.
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  await expect
    .poll(() =>
      page
        .locator('video')
        .first()
        .evaluate((v: HTMLVideoElement) => v.duration),
    )
    .toBeCloseTo(90, 0);
});

test('a photo is saved at 2560 pixels on its long edge', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  // A 12-megapixel photo, as a phone takes them.
  const photo = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#b5121b';
      ctx.fillRect(0, 0, 4000, 3000);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(600, 500, 1400, 800);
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
      response.url().includes('/storage/v1/object/upload/sign/post-photos/'),
  );
  await page
    .locator('input[type=file][accept*="image/jpeg"]')
    .first()
    .setInputFiles({ name: 'car.png', mimeType: 'image/png', buffer: photo });
  const response = await uploaded;
  expect(response.status()).toBe(200);
  const stored = response
    .url()
    .replace('/object/upload/sign/', '/object/public/')
    .replace(/\?.*$/, '');

  const size = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    return [bitmap.width, bitmap.height];
  }, stored);
  expect(size).toEqual([2560, 1920]);
});
