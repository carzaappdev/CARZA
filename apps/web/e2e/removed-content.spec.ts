import { expect, test } from '@playwright/test';
import { memberSignIn, onlyLocally, postPhoto, removeReported, reportPost } from './helpers';

// What Carza takes down stops being reachable. The post goes, and its photo leaves the public bucket
// (the server moves it to a private one): before, the photo stayed at its address for anyone who had it.

const AUTHOR = 'buyer3@carza.test';
const REPORTER = 'buyer2@carza.test';
const ADMIN = 'admin@carza.test';
const seenNotice = () => localStorage.setItem('carza:cookie-notice', 'ok');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally('Files are only stored on the local stack.');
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
  const { href, photoUrl } = await postPhoto(page, words);

  // Another member replies with a photo of their own, and reports the post.
  const reporterContext = await browser.newContext();
  const reporter = await reporterContext.newPage();
  await reporter.addInitScript(seenNotice);
  await memberSignIn(reporter, REPORTER);
  await reporter.goto(href);
  const reply = await postPhoto(reporter, `A reply to it ${Date.now()}`, '#b54d1b');
  await reportPost(reporter, href);
  await reporterContext.close();

  // Carza removes it from the report.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.addInitScript(seenNotice);
  await memberSignIn(admin, ADMIN);
  await removeReported(admin, words);
  await adminContext.close();

  // The post is gone with what was said under it, and so are the photos' addresses.
  for (const url of [photoUrl, reply.photoUrl])
    await expect.poll(async () => (await page.request.get(url)).ok()).toBe(false);
  await page.goto(href);
  await expect(page.locator('article', { hasText: words })).toHaveCount(0);
});
