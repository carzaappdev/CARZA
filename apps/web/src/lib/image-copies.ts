import 'server-only';
import { setTimeout as pause } from 'node:timers/promises';
import { getImageProps } from 'next/image';
import { after } from 'next/server';
import { clientEnv } from '@/env/client';
import { publicFileUrl } from '@/lib/storage';

/** Vercel is asked about this many pictures at a time. */
const AT_A_TIME = 8;
/** How long the storage's own cache can go on handing out a file that is gone: up to a minute. */
const STORAGE_CACHE_MS = 65_000;
/** How often it is tried again, that long apart, before it is given up: a function has five minutes. */
const MORE_TRIES = 3;
/** Only pictures have copies (`images` in next.config.ts), so none are looked for of a video. */
const PICTURE = /\.(jpg|png|webp)$/;
/** What a browser says it takes, for both copies of a size: in webp, and in the picture's own format. */
const FORMATS = ['image/webp', '*/*'];
/** The answers with no picture in them, not even one that was kept. */
const NOTHING_THERE = [400, 402, 404];
/** How many addresses are looked at together: four pictures in every size and format. */
const LOOKS = 120;

/**
 * Where these files were in public: one that Carza took down is asked about where it is held now, by what
 * took it down (a request can have taken it over from a report).
 */
const publicUrls = (files: string[]) => [
  ...new Set(files.map((file) => publicFileUrl(file.replace(/^(removed-content\/[^/]+\/)+/, '')))),
];

async function clear(sources: string[]) {
  try {
    // Loaded only when it's needed: it brings a lot along that nothing else here uses.
    const { dangerouslyDeleteBySrcImage } = await import('@vercel/functions');
    for (let i = 0; i < sources.length; i += AT_A_TIME)
      await dangerouslyDeleteBySrcImage(sources.slice(i, i + AT_A_TIME));
    return true;
  } catch (error) {
    console.error('Resized copies not cleared', { sources, error });
    return false;
  }
}

/**
 * Clears the resized copies that Vercel keeps of pictures (`next/image` makes them), once the pictures
 * themselves, each named "<bucket>/<path>", have left public reach: they would stay for a month. Does it
 * again a minute later, for a copy that a visit in between made from the storage's own cache, and goes on
 * trying for a few minutes when that doesn't work. Answers whether they are cleared so far. Anywhere but
 * on Vercel there are none to clear. `given`: the address a person gave for one of them (`source` of a
 * TakedownTarget).
 */
export async function clearImageCopies(files: string[], given?: string) {
  const pictures = publicUrls(files).filter((address) => PICTURE.test(address));
  const sources = given && !pictures.includes(given) ? [...pictures, given] : pictures;
  if (!sources.length) return true;
  after(async () => {
    for (let tries = 0; tries < MORE_TRIES; tries++) {
      await pause(STORAGE_CACHE_MS);
      if (await clear(sources)) return;
    }
  });
  return clear(sources);
}

/** Whether something opens there. An answer that doesn't say, two times in a row, counts as one that does. */
async function opens(address: string, accept: string, again = true): Promise<boolean> {
  try {
    const answer = await fetch(address, {
      headers: { accept },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    await answer.body?.cancel();
    if (answer.ok || NOTHING_THERE.includes(answer.status)) return answer.ok;
  } catch {
    // No answer.
  }
  return again ? opens(address, accept, false) : true;
}

/** Whether anything opens at one of these addresses, in one of these formats. */
async function anyOpens(addresses: string[], formats = ['*/*']) {
  const asks = addresses.flatMap((address) => formats.map((format) => ({ address, format })));
  for (let i = 0; i < asks.length; i += LOOKS) {
    const answers = await Promise.all(
      asks.slice(i, i + LOOKS).map(({ address, format }) => opens(address, format)),
    );
    if (answers.includes(true)) return true;
  }
  return false;
}

/** The addresses of every size that pages can ask for a picture in (`images` in next.config.ts). */
const sizesOf = (picture: string) =>
  getImageProps({ src: picture, alt: '', fill: true, sizes: '1px' }).props.srcSet?.match(
    /\/\S+/g,
  ) ?? [];

/**
 * Whether one of these files, or a resized copy of one, still opens for anyone, in any size and format: for
 * a removal request that is about to be closed, because nobody comes back for it afterwards. Takes the same
 * files as `clearImageCopies`, which comes first. On someone's own computer the question means nothing:
 * Next itself keeps the copies there, and nothing clears them.
 */
export async function copiesLeft(files: string[]) {
  const site = clientEnv.NEXT_PUBLIC_SITE_URL;
  if (['localhost', '127.0.0.1'].includes(new URL(site).hostname)) return false;
  const addresses = publicUrls(files);
  // The files themselves first: while the storage's own cache still hands out a picture, asking for a size
  // of it would make a new copy.
  if (await anyOpens(addresses)) return true;
  const sizes = addresses.filter((address) => PICTURE.test(address)).flatMap(sizesOf);
  return anyOpens(
    sizes.map((size) => new URL(size, site).href),
    FORMATS,
  );
}
