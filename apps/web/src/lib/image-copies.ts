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

/**
 * Where a file is in public, or was: one that Carza took down is asked about where it is held now, by what
 * took it down (a request can have taken it over from a report).
 */
const publicUrl = (file: string) => publicFileUrl(file.replace(/^(removed-content\/[^/]+\/)+/, ''));

/**
 * Clears the resized copies that Vercel keeps of pictures (`next/image` makes them), once the pictures
 * themselves, each named "<bucket>/<path>", have left public reach: they would stay for a month. Does it
 * again a minute later, for a copy that a visit in between made from the storage's own cache, and goes on
 * trying for a few minutes when that doesn't work. Answers whether they are cleared so far. Anywhere but
 * on Vercel there are none to clear. `given`: addresses that a person gave for them (`source` of a
 * TakedownTarget).
 */
export async function clearImageCopies(files: string[], given: string[] = []) {
  const pictures = [...new Set(files.map(publicUrl))].filter((address) => PICTURE.test(address));
  const groups: string[][] = [];
  for (let i = 0; i < pictures.length; i += AT_A_TIME)
    groups.push(pictures.slice(i, i + AT_A_TIME));
  // Each by itself: should Vercel not take one of them, the pictures still go.
  groups.push(...given.map((address) => [address]));
  if (!groups.length) return true;

  const clear = async () => {
    const errors: unknown[] = [];
    for (const addresses of groups)
      try {
        // Loaded only when it's needed: it brings a lot along that nothing else here uses.
        const { dangerouslyDeleteBySrcImage } = await import('@vercel/functions');
        await dangerouslyDeleteBySrcImage(addresses);
      } catch (error) {
        errors.push(error);
      }
    if (errors.length) console.error('Resized copies not cleared', { files, errors });
    return !errors.length;
  };
  after(async () => {
    for (let tries = 0; tries < MORE_TRIES; tries++) {
      await pause(STORAGE_CACHE_MS);
      if (await clear()) return;
    }
  });
  return clear();
}

/** So many files are looked for at a time, each in every size and format at once. */
const LOOKS = 4;
/** What a browser says it takes, for both copies of a size: in webp, and in the picture's own format. */
const FORMATS = ['image/webp', '*/*'];
/** The answers with no picture in them, not even one that was kept. */
const NOTHING_THERE = [400, 402, 404];
/** By then every one of the storage's caches has let go of a file, wherever it is. */
const SETTLED_MS = 2 * 60_000;

/** Whether something opens there. Anything but a clear no, two times in a row, counts as a yes. */
async function opens(address: string, accept = '*/*', again = true): Promise<boolean> {
  const answer = await fetch(address, {
    headers: { accept },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  await answer?.body?.cancel().catch(() => undefined);
  if (answer && NOTHING_THERE.includes(answer.status)) return false;
  return answer?.ok || !again || opens(address, accept, false);
}

/** The addresses of every size that pages can ask for a picture in (`images` in next.config.ts). */
const sizesOf = (picture: string) =>
  getImageProps({ src: picture, alt: '', fill: true, sizes: '1px' }).props.srcSet?.match(
    /\/\S+/g,
  ) ?? [];

/**
 * Which of these files still open for anyone: themselves, where they are or were in public, or else as a
 * resized copy in any size and format (`copy`, its address). For a removal request that is about to be
 * closed, because nobody comes back for it afterwards. One that was taken down only just now (`since`)
 * counts too, because nobody can tell yet; asking for a size of it could even make a copy. On someone's own
 * computer only the files themselves are looked for: Next keeps the copies there, and nothing clears them.
 */
export async function stillOpen(files: { file: string; since?: string | null }[]) {
  const site = clientEnv.NEXT_PUBLIC_SITE_URL;
  const local = ['localhost', '127.0.0.1'].includes(new URL(site).hostname);
  const look = async ({ file, since }: (typeof files)[number]) => {
    const itself = publicUrl(file);
    if (await opens(itself)) return { file, copy: null };
    if (local) return [];
    if (since && Date.now() - Date.parse(since) < SETTLED_MS) return { file, copy: null };
    if (!PICTURE.test(itself)) return [];
    const copies = sizesOf(itself).flatMap((size) =>
      FORMATS.map((format) => ({ address: new URL(size, site).href, format })),
    );
    const open = await Promise.all(copies.map(({ address, format }) => opens(address, format)));
    const copy = copies.find((_, i) => open[i]);
    return copy ? { file, copy: copy.address } : [];
  };
  const found: { file: string; copy: string | null }[] = [];
  for (let i = 0; i < files.length; i += LOOKS)
    found.push(...(await Promise.all(files.slice(i, i + LOOKS).map(look))).flat());
  return found;
}
