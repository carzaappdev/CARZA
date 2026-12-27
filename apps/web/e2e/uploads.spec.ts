import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { memberSignIn as signIn, pickFile, pickReel, storePhoto } from './helpers';

// Uploads, against the local stack's real Storage. A reel can be 1 GB and 3 minutes (50 MB and 60 seconds
// before), so big files go up a piece at a time and carry on after a dropped connection; photos are saved
// at 2560 px on their long edge (1600 before).

const MB = 1024 * 1024;
/** The piece size Storage takes: lib/upload.ts sends anything bigger in pieces of this. */
const PIECE = 6 * MB;
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
/** The folders `clipOf` wrote its big files to, removed when the tests are done. */
const temporary: string[] = [];

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  // These tests store real files. Where the Supabase address is known, it has to be the local stack's.
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Uploads are only tested against the local stack.',
  );
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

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
  const folder = mkdtempSync(join(tmpdir(), 'carza-reel-'));
  temporary.push(folder);
  const path = join(folder, 'clip.webm');
  writeFileSync(path, Buffer.concat([clip, padding]));
  return path;
}

test.afterAll(() => {
  for (const folder of temporary.splice(0)) rmSync(folder, { recursive: true, force: true });
});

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

/** How light the thumbnail of the reel on this page is: 0 is black, 255 is white. */
async function posterLight(page: Page) {
  const poster = await page.locator('video').first().getAttribute('poster');
  return page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const context = canvas.getContext('2d');
    context?.drawImage(bitmap, 0, 0, 8, 8);
    const pixels = [...(context?.getImageData(0, 0, 8, 8).data ?? [])];
    return pixels.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (8 * 8 * 3);
  }, poster ?? '');
}

test('a reel bigger than the old 50 MB cap uploads a piece at a time, and posts', async ({
  page,
}) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  await expect(page.getByText('Up to 3 minutes and 1 GB.')).toBeVisible();
  const pieces = watchPieces(page);

  // 60 MB: refused outright before ("That video is over 50 MB").
  await pickReel(page, clipOf(60 * MB));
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

  await pickReel(page, clipOf(13 * MB));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 90_000 });
  // The dropped piece was sent again from the same place; nothing started over.
  expect(dropped).toBe(true);
  expect(pieces).toEqual([0, PIECE, PIECE, 2 * PIECE]);

  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  expect(await storedBytes(page)).toBe(13 * MB);
});

/**
 * Holds a big upload's second piece back, so the upload is still running when the member changes their
 * mind. Answers with the first piece's arrival, Storage's answer to being asked to drop the upload,
 * and a way to let the held piece go.
 */
async function holdSecondPiece(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/upload/resumable/sign/**', async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH' && request.headers()['upload-offset'] !== '0') await held;
    // The held request has been cancelled by then; there is nothing to carry on with.
    return route.continue().catch(() => undefined);
  });
  const firstPiece = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.status() === 204,
  );
  const dropped = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      response.url().includes('/upload/resumable/sign/'),
  );
  dropped.catch(() => undefined); // not every test drops its upload
  return { firstPiece, dropped, release };
}

test('picking another clip drops the half-sent one from Storage', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  const { firstPiece, dropped, release } = await holdSecondPiece(page);

  await pickReel(page, clipOf(13 * MB));
  await firstPiece;
  await pickFile(page.getByRole('button', { name: 'Change' }), fixture('ninety-seconds.webm'));
  // Storage is asked to forget the first clip's upload, and does.
  expect((await dropped).status()).toBe(204);
  release();
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 60_000 });
});

test('leaving the page mid-upload drops the half-sent clip too', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  const { firstPiece, dropped, release } = await holdSecondPiece(page);

  await pickReel(page, clipOf(13 * MB));
  await firstPiece;
  // What the browser tells a page that is being closed or left.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect((await dropped).status()).toBe(204);
  release();
});

test('the pieces only ever go to our own Storage, whatever address comes back', async ({
  page,
}) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');

  // Storage answers a new upload with the address to send the pieces to. Here that answer names
  // another site, as a misconfigured proxy in front of Storage could.
  const elsewhere: string[] = [];
  await page.route('**/elsewhere.invalid/**', (route) => {
    elsewhere.push(route.request().url());
    return route.abort();
  });
  let storage = '';
  await page.route('**/upload/resumable/sign', async (route) => {
    const response = await route.fetch();
    const location = new URL(response.headers().location ?? '');
    storage = location.origin;
    await route.fulfill({
      response,
      headers: { ...response.headers(), location: `https://elsewhere.invalid${location.pathname}` },
    });
  });
  const pieces: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') pieces.push(new URL(request.url()).origin);
  });

  await pickReel(page, clipOf(13 * MB));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(storage).not.toBe('');
  expect(pieces).toEqual([storage, storage, storage]);
  expect(elsewhere).toEqual([]);
});

test('a 90-second reel posts: the old limit was a minute', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  await page.goto('/reels/new');
  await pickReel(page, fixture('ninety-seconds.webm'));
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

/**
 * Makes this page's videos keep quiet, as iPhone Safari's can for a clip picked from the library: the
 * video is there to read, but "loaded" and "seeked" are never announced.
 */
const quietVideos = (page: Page) =>
  page.addInitScript(() => {
    const quiet = ['loadeddata', 'canplay', 'canplaythrough', 'seeked'];
    const listen = EventTarget.prototype.addEventListener;
    Object.defineProperty(HTMLMediaElement.prototype, 'addEventListener', {
      value(
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (!quiet.includes(type)) listen.call(this, type, listener, options);
      },
    });
    for (const type of quiet) {
      Object.defineProperty(HTMLMediaElement.prototype, `on${type}`, { set() {}, get: () => null });
    }
  });

// These five sign in as another member: a member can start ten reel uploads an hour, and the tests
// above use most of buyer3's.

test('a reel goes up when the phone never says the video has loaded', async ({ page }) => {
  // The picker waited on those announcements, so it sat on "reading" for good and nothing was
  // uploaded. This is the part of an iPhone's behaviour that the old code could not survive; the
  // next test is the phone that also holds the video back.
  await quietVideos(page);
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/reels/new');
  await pickReel(page, fixture('clip.webm'));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
});

test('a reel goes up with its picture when the phone holds the video back until it is played', async ({
  page,
}) => {
  // What Safari on an iPhone does: it stops at a video's details and loads no picture until the video
  // plays, and a jump asked for before that never ends. Every thumbnail made there was black.
  await quietVideos(page);
  await page.addInitScript(() => {
    const played = new WeakSet<HTMLMediaElement>();
    const stuck = new WeakSet<HTMLMediaElement>();
    const media = HTMLMediaElement.prototype;
    const { play } = media;
    const real = (name: 'readyState' | 'seeking' | 'currentTime') =>
      Object.getOwnPropertyDescriptor(media, name);
    const [state, seeking, time] = [real('readyState'), real('seeking'), real('currentTime')];
    Object.defineProperties(media, {
      play: {
        value(this: HTMLMediaElement) {
          played.add(this);
          return play.call(this);
        },
      },
      readyState: {
        get(this: HTMLMediaElement) {
          const now = Number(state?.get?.call(this));
          return played.has(this) ? now : Math.min(now, HTMLMediaElement.HAVE_METADATA);
        },
      },
      seeking: {
        get(this: HTMLMediaElement) {
          return stuck.has(this) || seeking?.get?.call(this);
        },
      },
      currentTime: {
        get(this: HTMLMediaElement) {
          return time?.get?.call(this);
        },
        set(this: HTMLMediaElement, seconds: number) {
          if (!played.has(this)) stuck.add(this);
          time?.set?.call(this, seconds);
        },
      },
    });
  });
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/reels/new');
  await pickReel(page, fixture('clip.webm'));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  expect(await posterLight(page)).toBeGreaterThan(50);
});

test('a video that begins dark gets its thumbnail from further in', async ({ page }) => {
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/reels/new');
  // Four seconds, black for the first one and a half.
  await pickReel(page, fixture('dark-start.webm'));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  expect(await posterLight(page)).toBeGreaterThan(50);
});

test('a phone in low power mode still gets a thumbnail', async ({ page }) => {
  // It plays no video by itself, so there is no picture to take from one. Safari can open a video's
  // beginning as a picture. This browser can't, so here it opens as a white one.
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      value: () => Promise.reject(new DOMException('Low power mode', 'NotAllowedError')),
    });
    const state = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState');
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      get(this: HTMLMediaElement) {
        return Math.min(Number(state?.get?.call(this)), HTMLMediaElement.HAVE_METADATA);
      },
    });
    const open = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (file) => {
      const beginning = !(file instanceof File) && file instanceof Blob && file.size > 0;
      if (!beginning || !file.type.startsWith('video/')) return open(file);
      const white = document.createElement('canvas');
      white.width = white.height = 8;
      const context = white.getContext('2d');
      if (context) context.fillStyle = 'white';
      context?.fillRect(0, 0, 8, 8);
      return white.toDataURL();
    };
  });
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/reels/new');
  await pickReel(page, fixture('clip.webm'));
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
  expect(await posterLight(page)).toBeGreaterThan(250);
});

test('a reel still posts when the phone won’t hand over a frame for its poster', async ({
  page,
}) => {
  // A phone can hold a video's picture back until it plays, and then not play it: in low power mode
  // it refuses, and a video it never loads leaves the request to play it unanswered for good.
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'drawImage', {
      value(this: CanvasRenderingContext2D, ...args: Parameters<typeof draw>) {
        if (!(args[0] instanceof HTMLVideoElement)) draw.apply(this, args);
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      value: () => new Promise<void>(() => {}),
    });
  });
  await signIn(page, 'buyer2@carza.test');
  await page.goto('/reels/new');
  await pickReel(page, fixture('clip.webm'));
  // It gives the phone a few seconds, then carries on with a plain poster.
  await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Post reel' }).click();
  await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
});

// Mahdy, 2026-12-23: "allow users to post videos directly from feed". A video in the post box is posted as a
// reel, which the feed shows among the posts. The launch build's feed has no reels, so its box takes none.
test.describe('a video in the feed’s post box', () => {
  const MEMBER = 'demo-staff@carza.test';
  const PREVIEW = 'form[data-composer] video';
  const words = () => `Straight from the feed ${Date.now()}`;

  test.beforeEach(async ({ page }) => {
    const marketplace = await page.request.get('/search');
    test.skip(marketplace.status() === 404, 'The launch build’s feed shows no reels.');
    await signIn(page, MEMBER);
  });

  const box = (page: Page) => page.getByLabel('New post');
  const post = (page: Page) =>
    page.locator('form[data-composer]').getByRole('button', { name: 'Post', exact: true });
  const button = (page: Page, name: string) => page.getByRole('button', { name });
  const pick = (page: Page, file: string) => pickFile(button(page, 'Add a video'), file);
  const newest = (page: Page) => page.getByRole('main').getByRole('article').first();
  const toMarketplace = (page: Page) =>
    page
      .getByRole('navigation', { name: 'Main' })
      .last()
      .getByRole('link', { name: 'Marketplace' })
      .click();

  test('is posted with its words, and is at the top of the feed at once', async ({ page }) => {
    // These fit a post, but are too many for a video: it says so, and taking the video out is enough.
    await box(page).fill('x'.repeat(301));
    await pick(page, fixture('clip.webm'));
    await expect(page.locator(PREVIEW)).toBeVisible();
    await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('you can write up to 300 characters')).toBeVisible();
    await expect(post(page)).toBeDisabled();
    // One video, and no photos beside it.
    await expect(button(page, 'Add a video')).toBeDisabled();
    await expect(button(page, 'Add photos')).toBeDisabled();
    await button(page, 'Remove video').click();
    await expect(page.locator(PREVIEW)).toHaveCount(0);
    await expect(post(page)).toBeEnabled();
    await expect(button(page, 'Add photos')).toBeEnabled();

    const caption = words();
    await box(page).fill(caption);
    await pick(page, fixture('clip.webm'));
    await expect(page.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
    await post(page).click();
    await expect(newest(page)).toContainText(caption);
    await expect(page.getByText('Posted', { exact: true })).toBeVisible();
    await expect(newest(page).getByRole('link', { name: /^Open reel by / })).toHaveAttribute(
      'href',
      /^\/reels\/[0-9a-f-]{36}$/,
    );
    // The box is ready for the next post.
    await expect(box(page)).toHaveValue('');
    await expect(page.locator(PREVIEW)).toHaveCount(0);

    // A reply is no place for a reel.
    await page.goto('/?feed=for-you');
    await page.getByRole('article').locator('a[href^="/p/"]').first().click();
    await expect(page.getByLabel('Your reply')).toBeVisible();
    await expect(button(page, 'Add photos')).toBeVisible();
    await expect(button(page, 'Add a video')).toHaveCount(0);
  });

  test('goes on uploading while its member looks around Carza', async ({ page }) => {
    const { firstPiece, release } = await holdSecondPiece(page);
    const caption = words();
    await pick(page, clipOf(13 * MB));
    await box(page).fill(caption);
    await firstPiece;
    // The other feed is another list, but the same post box.
    await page.getByRole('link', { name: 'Following', exact: true }).click();
    await expect(page).toHaveURL(/feed=following/);
    await expect(page.locator(PREVIEW)).toBeVisible();
    await expect(box(page)).toHaveValue(caption);
    await post(page).click();
    // The rest of the app isn't held up by it.
    await toMarketplace(page);
    await expect(page).toHaveURL(/\/search/);
    const notice = page.getByText('Posting your video…');
    await expect(notice).toBeVisible();
    release();
    await expect(page.getByText('Posted', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(notice).toHaveCount(0);
    await button(page, 'View').click();
    await expect(page).toHaveURL(/\/reels\/[0-9a-f-]{36}$/);
    await expect(page.getByText(caption)).toBeVisible();
    expect(await storedBytes(page)).toBe(13 * MB);
  });

  test('is dropped when it’s taken out, or left behind unposted', async ({ page }) => {
    const caption = words();
    const first = await holdSecondPiece(page);
    await pick(page, clipOf(13 * MB));
    await box(page).fill(caption);
    await first.firstPiece;
    // Even after Post, as long as it's still going up.
    await post(page).click();
    await expect(post(page)).toBeDisabled();
    await button(page, 'Remove video').click();
    expect((await first.dropped).status()).toBe(204);
    first.release();
    await expect(box(page)).toHaveValue(caption);
    await expect(post(page)).toBeEnabled();

    const second = await holdSecondPiece(page);
    await pick(page, clipOf(13 * MB));
    await second.firstPiece;
    await toMarketplace(page);
    expect((await second.dropped).status()).toBe(204);
    second.release();
    await expect(page.getByText('Posting your video…')).toHaveCount(0);
  });

  test('stays in the box when it doesn’t get through, and goes up on the next try', async ({
    page,
  }) => {
    const storage = '**/upload/sign/reels/**';
    await page.route(storage, (route) => route.abort('internetdisconnected'));
    const caption = words();
    await pick(page, fixture('clip.webm'));
    await box(page).fill(caption);
    await expect(page.locator(PREVIEW)).toBeVisible();
    await post(page).click();
    await expect(page.getByText('The upload didn’t finish.')).toBeVisible();
    await expect(page.locator(PREVIEW)).toBeVisible();
    await expect(box(page)).toHaveValue(caption);
    await page.unroute(storage);

    // Now the clip arrives and is posted, but the answer gets lost on its way back.
    let lost = false;
    await page.route(
      (url) => url.pathname === '/',
      async (route) => {
        if (lost || !route.request().postData()?.includes('videoPath')) return route.fallback();
        lost = true;
        await route.fetch();
        return route.abort('connectionreset');
      },
    );
    await post(page).click();
    await expect(page.getByText('Couldn’t post your video.')).toBeVisible();
    // Trying again shows the video, and doesn't post it twice.
    await post(page).click();
    await expect(newest(page)).toContainText(caption);
    await page.goto('/?feed=following');
    await expect(page.getByRole('article').filter({ hasText: caption })).toHaveCount(1);
  });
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

test('resized copies are made of what Carza shows, by its own address only', async ({ page }) => {
  await signIn(page, 'buyer3@carza.test');
  const input = page.locator('input[type=file][accept*="image/jpeg"]').first();
  const photo = await storePhoto(page, input, 'post-photos');
  const copyOf = async (address: string) => {
    const url = encodeURIComponent(address);
    return (await page.request.get(`/_next/image?url=${url}&w=640&q=75`)).status();
  };
  for (const shown of [photo, '/brand/carza-logo-black.png'])
    expect(await copyOf(shown), shown).toBe(200);
  for (const other of [`${photo}?1`, photo.replace('post-photos', 'post%2Dphotos'), '/icon.png'])
    expect(await copyOf(other), other).toBe(400);
});
