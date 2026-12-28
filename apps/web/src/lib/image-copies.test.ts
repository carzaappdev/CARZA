import { setTimeout as pause } from 'node:timers/promises';
import { after } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clientEnv } from '@/env/client';
import { clearImageCopies, copiesLeft } from './image-copies';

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

  it('clears them by the address a person gave for it too', async () => {
    const plain = 'https://db.test/storage/v1/object/public/post-photos/a/1.webp';
    await clearImageCopies(['post-photos/a/1.webp'], plain);
    await clearImageCopies(['post-photos/a/1.webp'], 'https://db.test/as-they-gave-it');
    expect(
      purge.dangerouslyDeleteBySrcImage.mock.calls.map(([sources]: unknown[]) => sources),
    ).toEqual([[plain], [plain, 'https://db.test/as-they-gave-it']]);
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

describe('copiesLeft', () => {
  const PLAIN = 'https://db.test/storage/v1/object/public/post-photos/a/1.webp';
  /** What still opens: a picture's own address, or a size of it in one format. */
  const open = new Set<string>();
  const size = (source: string, width: number, accept: string) =>
    `https://carza.test/_next/image?url=${encodeURIComponent(source)}&w=${width}&q=75 ${accept}`;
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

  it('looks for a picture that was taken down in every size and format there is', async () => {
    expect(await copiesLeft(['removed-content/7e1f/post-photos/a/1.webp'])).toBe(false);
    const asked = ask.mock.calls.map(([address, { headers }]) => `${address} ${headers.accept}`);
    const widths = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
    expect(asked).toEqual([
      `${PLAIN} */*`,
      ...widths.flatMap((width) =>
        ['image/webp', '*/*'].map((format) => size(PLAIN, width, format)),
      ),
    ]);
  });

  it('looks for a video only where it was', async () => {
    const video = 'https://db.test/storage/v1/object/public/reels/a/1.mp4';
    expect(await copiesLeft(['removed-content/7e1f/reels/a/1.mp4'])).toBe(false);
    expect(ask.mock.calls.map(([address]) => address)).toEqual([video]);
    open.add(video);
    expect(await copiesLeft(['removed-content/7e1f/reels/a/1.mp4'])).toBe(true);
  });

  it('finds a single one', async () => {
    open.add(size(PLAIN, 1080, '*/*'));
    expect(await copiesLeft(['avatars/a/2.jpg', 'post-photos/a/1.webp'])).toBe(true);
  });

  it('looks for the picture itself first: while that still opens, asking for a size makes a copy', async () => {
    open.add(PLAIN);
    expect(await copiesLeft(['post-photos/a/1.webp'])).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });

  it('asks again where the answer says nothing, and then takes it for one that opens', async () => {
    ask.mockRejectedValueOnce(new Error('No connection.'));
    ask.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await copiesLeft(['post-photos/a/1.webp'])).toBe(false);
    ask.mockResolvedValueOnce(new Response('', { status: 503 }));
    ask.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await copiesLeft(['post-photos/a/1.webp'])).toBe(true);
  });

  it('has nothing to look for on someone’s own computer, where nothing clears the copies', async () => {
    clientEnv.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000';
    expect(await copiesLeft(['post-photos/a/1.webp'])).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});
