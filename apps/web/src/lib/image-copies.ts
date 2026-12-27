import 'server-only';
import { setTimeout as pause } from 'node:timers/promises';
import { after } from 'next/server';
import { publicFileUrl } from '@/lib/storage';

/** Vercel is asked about this many pictures at a time. */
const AT_A_TIME = 8;
/** How long the storage's own cache can go on handing out a file that is gone: up to a minute. */
const STORAGE_CACHE_MS = 65_000;
/** How often it is tried again, that long apart, before it is given up: a function has five minutes. */
const MORE_TRIES = 3;
/** Only pictures have copies (`images` in next.config.ts), so nothing is asked about a video. */
const PICTURE = /\.(jpg|png|webp)$/;

/**
 * Where the file was in public: one that Carza took down is asked about where it is held now, by what
 * took it down (a request can have taken it over from a report).
 */
const publicUrl = (file: string) => publicFileUrl(file.replace(/^(removed-content\/[^/]+\/)+/, ''));

async function clear(pictures: string[]) {
  try {
    // Loaded only when it's needed: it brings a lot along that nothing else here uses.
    const { dangerouslyDeleteBySrcImage } = await import('@vercel/functions');
    for (let i = 0; i < pictures.length; i += AT_A_TIME)
      await dangerouslyDeleteBySrcImage(pictures.slice(i, i + AT_A_TIME).map(publicUrl));
    return true;
  } catch (error) {
    console.error('Resized copies not cleared', { pictures, error });
    return false;
  }
}

/**
 * Clears the resized copies that Vercel keeps of pictures (`next/image` makes them), once the pictures
 * themselves, each named "<bucket>/<path>", have left public reach: they would stay for a month. Does it
 * again a minute later, for a copy that a visit in between made from the storage's own cache, and goes on
 * trying for a few minutes when that doesn't work. Answers whether they are cleared so far. Anywhere but
 * on Vercel there are none to clear.
 */
export async function clearImageCopies(files: string[]) {
  const pictures = files.filter((file) => PICTURE.test(file));
  if (!pictures.length) return true;
  after(async () => {
    for (let tries = 0; tries < MORE_TRIES; tries++) {
      await pause(STORAGE_CACHE_MS);
      if (await clear(pictures)) return;
    }
  });
  return clear(pictures);
}
