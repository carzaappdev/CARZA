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
const later = () => vi.mocked(after).mock.calls.forEach(([task]) => (task as () => unknown)());

describe('clearImageCopies', () => {
  beforeEach(() => vi.clearAllMocks());

  it('clears the copies by the address the pages show the picture from', async () => {
    expect(await clearImageCopies(['post-photos/a/1.webp', 'avatars/a/2.jpg'])).toBe(true);
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledExactlyOnceWith(
      [
        'https://db.test/storage/v1/object/public/post-photos/a/1.webp',
        'https://db.test/storage/v1/object/public/avatars/a/2.jpg',
      ],
      undefined,
    );
  });

  it('asks for one that a report took down by the address it had', async () => {
    await clearImageCopies(['removed-content/7e1f/post-photos/a/1.webp']);
    expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledExactlyOnceWith(
      ['https://db.test/storage/v1/object/public/post-photos/a/1.webp'],
      undefined,
    );
  });

  it('does it again once the storage’s own cache has let go of the file', async () => {
    await clearImageCopies(['post-photos/a/1.webp']);
    later();
    await vi.waitFor(() => expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledTimes(2));
    expect(vi.mocked(pause).mock.calls[0]?.[0]).toBeGreaterThan(60_000);
  });

  it('asks for a few at a time', async () => {
    await clearImageCopies(Array.from({ length: 20 }, (_, i) => `post-photos/a/${i}.webp`));
    const sizes = purge.dangerouslyDeleteBySrcImage.mock.calls.map(
      ([addresses]: unknown[]) => (addresses as string[]).length,
    );
    expect(sizes).toEqual([8, 8, 4]);
  });

  it('says so when they aren’t cleared, and still tries again later', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    purge.dangerouslyDeleteBySrcImage.mockRejectedValueOnce(new Error('Not now.'));
    expect(await clearImageCopies(['post-photos/a/1.webp'])).toBe(false);
    expect(log).toHaveBeenCalledOnce();
    later();
    await vi.waitFor(() => expect(purge.dangerouslyDeleteBySrcImage).toHaveBeenCalledTimes(2));
  });

  it('has nothing to do for something without pictures', async () => {
    expect(await clearImageCopies([])).toBe(true);
    expect(after).not.toHaveBeenCalled();
    expect(purge.dangerouslyDeleteBySrcImage).not.toHaveBeenCalled();
  });
});
