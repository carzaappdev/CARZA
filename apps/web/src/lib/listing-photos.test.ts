import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearImageCopies } from './image-copies';
import { deleteListingPhotos } from './listing-photos';
import { createAdminClient } from './supabase/admin';

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('./image-copies', () => ({ clearImageCopies: vi.fn() }));
vi.mock('./supabase/admin', () => ({ createAdminClient: vi.fn() }));

const CAR = '5b0c1f5e-0f0b-4c39-9d3f-3a3c9b1f2a10';
const OTHER = '9a7d2c44-6a53-4c0e-8a51-7be0d2f1c933';

let files: string[] = [];
let photosOf: string[] = [];
const remove = vi.fn((paths: string[]) => {
  files = files.filter((file) => !paths.includes(file));
  return Promise.resolve<{ data: { name: string }[] | null; error: Error | null }>({
    data: paths.map((name) => ({ name })),
    error: null,
  });
});

/** The stored files and the rows that `deleteListingPhotos` works on, and nothing else of the client. */
const admin = {
  storage: {
    from: () => ({
      list: (folder: string, { limit }: { limit: number }) => {
        const inside = files.filter((file) => file.startsWith(`${folder}/`)).slice(0, limit);
        return Promise.resolve({ data: inside.map((file) => ({ name: file.split('/')[1] })) });
      },
      remove,
    }),
  },
  from: () => ({
    delete: () => ({
      eq: (_: string, id: string) => {
        photosOf = photosOf.filter((car) => car !== id);
        return Promise.resolve({ error: null });
      },
    }),
  }),
};

describe('deleteListingPhotos', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createAdminClient).mockReturnValue(
      admin as unknown as ReturnType<typeof createAdminClient>,
    );
    files = [...Array.from({ length: 130 }, (_, i) => `${CAR}/${i}.webp`), `${OTHER}/1.webp`];
    photosOf = [CAR, OTHER];
  });

  it('deletes every photo of the car, and no other car’s', async () => {
    await deleteListingPhotos(CAR);
    expect(files).toEqual([`${OTHER}/1.webp`]);
    expect(photosOf).toEqual([OTHER]);
    const cleared = vi.mocked(clearImageCopies).mock.calls.flatMap(([names]) => names);
    expect(cleared).toHaveLength(130);
    expect(cleared[0]).toBe(`listing-photos/${CAR}/0.webp`);
    expect(log).not.toHaveBeenCalled();
  });

  it('finds them by an id in capitals too', async () => {
    await deleteListingPhotos(CAR.toUpperCase());
    expect(files).toEqual([`${OTHER}/1.webp`]);
  });

  it('says so when files are left, and keeps what the listing says about them', async () => {
    remove.mockResolvedValueOnce({ data: null, error: new Error('Not now.') });
    await deleteListingPhotos(CAR);
    expect(photosOf).toEqual([CAR, OTHER]);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('files left'), { listingId: CAR });
  });

  it('says so where the server has no key of its own', async () => {
    vi.mocked(createAdminClient).mockReturnValue(null);
    await deleteListingPhotos(CAR);
    expect(files).toHaveLength(131);
    expect(log).toHaveBeenCalledOnce();
  });
});
