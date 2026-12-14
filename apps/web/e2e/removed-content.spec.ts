import { expect, test } from '@playwright/test';
import { memberSignIn } from './helpers';

// What Carza takes down stops being reachable. The post goes, and its photo leaves the public bucket
// (the server moves it to a private one): before, the photo stayed at its address for anyone who had it.

const AUTHOR = 'buyer3@carza.test';
const REPORTER = 'buyer2@carza.test';
const ADMIN = 'admin@carza.test';
const seenNotice = () => localStorage.setItem('carza:cookie-notice', 'ok');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  // This test stores a real file. Where the Supabase address is known, it has to be the local stack's.
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Files are only stored on the local stack.',
  );
  await page.addInitScript(seenNotice);
});

test('a reported post that Carza removes takes its photo out of public reach', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const words = `Check for removed content ${Date.now()}`;

  // A member posts a photo.
  await memberSignIn(page, AUTHOR);
  const photo = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#1b4db5';
      ctx.fillRect(0, 0, 800, 600);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      let binary = '';
      for (const byte of new Uint8Array(await blob.arrayBuffer()))
        binary += String.fromCharCode(byte);
      return btoa(binary);
    }),
    'base64',
  );
  const stored = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes('/storage/v1/object/upload/sign/post-photos/'),
  );
  await page
    .locator('input[type=file][accept*="image/jpeg"]')
    .first()
    .setInputFiles({ name: 'car.png', mimeType: 'image/png', buffer: photo });
  const put = await stored;
  expect(put.status()).toBe(200);
  await page.getByLabel('New post').fill(words);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  const post = page.locator('article', { hasText: words }).first();
  await expect(post).toBeVisible();
  const href = await post.locator('a[href^="/p/"]').first().getAttribute('href');
  if (!href) throw new Error('The post has no link to its own page.');
  expect(href).toMatch(/^\/p\/[0-9a-f-]{36}$/);

  // Its photo is in the public bucket, at an address anyone can open.
  const address = new URL(put.url());
  const path = address.pathname.split('/post-photos/')[1];
  const photoUrl = `${address.origin}/storage/v1/object/public/post-photos/${path}`;
  expect((await page.request.get(photoUrl)).ok()).toBe(true);

  // Another member reports the post.
  const reporterContext = await browser.newContext();
  const reporter = await reporterContext.newPage();
  await reporter.addInitScript(seenNotice);
  await memberSignIn(reporter, REPORTER);
  await reporter.goto(href);
  const theirs = reporter.locator('article', { hasText: words }).first();
  await theirs.getByRole('button', { name: 'More' }).click();
  await reporter.getByRole('menuitem', { name: 'Report post' }).click();
  await reporter.getByRole('dialog').getByText('Spam', { exact: true }).click();
  await reporter.getByRole('button', { name: 'Send report' }).click();
  await expect(reporter.getByText('Thanks for letting us know')).toBeVisible();
  await reporterContext.close();

  // Carza removes it from the report.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.addInitScript(seenNotice);
  await memberSignIn(admin, ADMIN);
  await admin.goto('/account/reports');
  admin.on('dialog', (dialog) => void dialog.accept());
  await admin
    .getByRole('listitem')
    .filter({ hasText: words })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(admin.getByText('Removed', { exact: true })).toBeVisible();
  await adminContext.close();

  // The post is gone, and so is the photo's address.
  await expect.poll(async () => (await page.request.get(photoUrl)).ok()).toBe(false);
  await page.goto(href);
  await expect(page.locator('article', { hasText: words })).toHaveCount(0);
});
