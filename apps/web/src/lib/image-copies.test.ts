import { setTimeout as pause } from 'node:timers/promises';
import { after } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearImageCopies } from './image-copies';

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(() => Promise.resolve()) }));
vi.mock('@/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test' } }));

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
