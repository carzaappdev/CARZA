import { setTimeout as pause } from 'node:timers/promises';
import { after } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clientEnv } from '@/env/client';
import { clearImageCopies, stillOpen } from './image-copies';

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(() => Promise.resolve()) }));
vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SITE_URL: 'https://carza.test',
  },
}));

/** What Vercel gives a function that runs there, and the package reads. */
const purge = { dangerouslyDeleteBySrcImage: vi.fn(() => Promise.resolve()) };
vi.stubGlobal(Symbol.for('@vercel/request-context') as unknown as string, {
  get: () => ({ purge }),
});

/** Runs what was left for after the answer. */
const later = () =>
  Promise.all(vi.mocked(after).mock.calls.map(([task]) => (task as () => unknown)()));

describe('clearImageCopies', () => {
  beforeEach(() => vi.resetAllMocks());

  it('clears the copies of pictures by the address the pages show them from', async () => {
    const files = ['post-photos/a/1.webp', 'reels/a/1.mp4', 'avatars/a/2.jpg'];
    expect(await clearImageCopies(files)).toBe(true);
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledExactlyOnceWith(
      [
        'https://db.test/storage/v1/object/public/post-photos/a/1.webp',
        'https://db.test/storage/v1/object/public/avatars/a/2.jpg',
      ],
      undefined,
    );
  });

  it('asks for one that is held by the address it had, also once a request took it over', async () => {
    await clearImageCopies([
      'removed-content/7e1f/post-photos/a/1.webp',
      'removed-content/9b2c/removed-content/7e1f/post-photos/a/2.webp',
    ]);
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledExactlyOnceWith(
      [
        'https://db.test/storage/v1/object/public/post-photos/a/1.webp',
        'https://db.test/storage/v1/object/public/post-photos/a/2.webp',
      ],
      undefined,
    );
  });

  it('does it again once the storage’s own cache has let go of the file', async () => {
    await clearImageCopies(['post-photos/a/1.webp']);
    await later();
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledTimes(2);
    expect(vi.mocked(pause).mock.calls[0]?.[0]).toBeGreaterThan(60_000);
  });

  it('clears what else it is given, each by itself', async () => {
    await clearImageCopies(['post-photos/a/1.webp'], ['https://db.test/2', 'https://db.test/3']);
    expect(
      purge.dangerouslyDeleteBySrcImage.mock.calls.map(([addresses]: unknown[]) => addresses),
    ).toEqual([
      ['https://db.test/storage/v1/object/public/post-photos/a/1.webp'],
      ['https://db.test/2'],
      ['https://db.test/3'],
    ]);
  });

  it('goes on with the others when one of them isn’t taken', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    purge.dangerouslyDeleteBySrcImage.mockRejectedValueOnce(new Error('Not this one.'));
    const files = Array.from({ length: 10 }, (_, i) => `post-photos/a/${i}.webp`);
    expect(await clearImageCopies(files)).toBe(false);
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledOnce();
  });

  it('asks for a few at a time', async () => {
    await clearImageCopies(Array.from({ length: 20 }, (_, i) => `post-photos/a/${i}.webp`));
    const sizes = purge.dangerouslyDeleteBySrcImage.mock.calls.map(
      ([addresses]: unknown[]) => (addresses as string[]).length,
    );
    expect(sizes).toEqual([8, 8, 4]);
  });

  it('says so when they aren’t cleared, and goes on trying for a few minutes', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    purge.dangerouslyDeleteBySrcImage.mockRejectedValue(new Error('Not now.'));
    expect(await clearImageCopies(['post-photos/a/1.webp'])).toBe(false);
    expect(log).toHaveBeenCalledOnce();
    await later();
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledTimes(4);
  });

  it('has nothing to do for something without pictures', async () => {
    expect(await clearImageCopies([])).toBe(true);
    expect(await clearImageCopies(['shop-videos/a/1.mp4'])).toBe(true);
    expect(after).not.toHaveBeenCalled();
    expect(purge.dangerouslyDeleteBySrcImage).not.toHaveBeenCalled();
  });
});

describe('stillOpen', () => {
  const HELD = 'removed-content/7e1f/post-photos/a/1.webp';
  const PLAIN = 'https://db.test/storage/v1/object/public/post-photos/a/1.webp';
  /** What still opens: a picture's own address, or a size of it in one format. */
  const open = new Set<string>();
  const size = (width: number) =>
    `https://carza.test/_next/image?url=${encodeURIComponent(PLAIN)}&w=${width}&q=75`;
  const ask = vi.fn((address: string, { headers }: { headers: { accept: string } }) =>
    Promise.resolve(
      new Response('', {
        status: open.has(address) || open.has(`${address} ${headers.accept}`) ? 200 : 400,
      }),
    ),
  );
  vi.stubGlobal('fetch', ask);

  beforeEach(() => {
    open.clear();
    ask.mockClear();
    clientEnv.NEXT_PUBLIC_SITE_URL = 'https://carza.test';
  });

  it('looks for a picture where it was, and in every size and format there is', async () => {
    expect(await stillOpen([{ file: HELD }])).toEqual([]);
    const asked = ask.mock.calls.map(([address, { headers }]) => `${address} ${headers.accept}`);
    const widths = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
    expect(asked).toEqual([
      `${PLAIN} */*`,
      ...widths.flatMap((width) => [`${size(width)} image/webp`, `${size(width)} */*`]),
    ]);
  });

  it('looks for a video only where it was', async () => {
    const file = 'removed-content/7e1f/reels/a/1.mp4';
    const video = 'https://db.test/storage/v1/object/public/reels/a/1.mp4';
    expect(await stillOpen([{ file }])).toEqual([]);
    expect(ask.mock.calls.map(([address]) => address)).toEqual([video]);
    open.add(video);
    expect(await stillOpen([{ file }])).toEqual([{ file, copy: null }]);
  });

  it('finds a single copy, also of the last of many', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ file: `avatars/a/${i}.jpg` }));
    open.add(`${size(3840)} */*`);
    expect(await stillOpen([...many, { file: HELD }])).toEqual([{ file: HELD, copy: size(3840) }]);
  });

  it('asks for no size of one that opens itself, or was taken down only just now', async () => {
    open.add(PLAIN);
    expect(await stillOpen([{ file: HELD }])).toEqual([{ file: HELD, copy: null }]);
    expect(ask).toHaveBeenCalledOnce();
    open.clear();
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
    expect(await stillOpen([{ file: HELD, since: ago(100) }])).toEqual([
      { file: HELD, copy: null },
    ]);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(await stillOpen([{ file: HELD, since: ago(130) }])).toEqual([]);
  });

  it('asks again where the answer says nothing, and then takes it for one that opens', async () => {
    ask.mockRejectedValueOnce(new Error('No connection.'));
    ask.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await stillOpen([{ file: HELD }])).toEqual([]);
    ask.mockResolvedValueOnce(new Response('', { status: 503 }));
    ask.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await stillOpen([{ file: HELD }])).toEqual([{ file: HELD, copy: null }]);
  });

  it('looks only for the files themselves on someone’s own computer', async () => {
    clientEnv.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000';
    const just = { file: HELD, since: new Date().toISOString() };
    expect(await stillOpen([just])).toEqual([]);
    expect(ask.mock.calls.map(([address]) => address)).toEqual([PLAIN]);
    open.add(PLAIN);
    expect(await stillOpen([just])).toEqual([{ file: HELD, copy: null }]);
  });
});
