import type { TypedClient } from '@carza/db';
import { after } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearImageCopies } from './image-copies';
import { deleteFiles, filesUnder } from './stored-files';

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('./image-copies', () => ({ clearImageCopies: vi.fn() }));

const store = { remove: vi.fn(), list: vi.fn() };
const from = vi.fn(() => store);
const client = { storage: { from } } as unknown as TypedClient;

beforeEach(() => vi.clearAllMocks());

describe('deleteFiles', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});

  it('deletes them, and clears their resized copies', async () => {
    store.remove.mockResolvedValueOnce({ data: [{ name: 'a/1.webp' }, { name: 'a/2.webp' }] });
    expect(await deleteFiles(client, 'post-photos', ['a/1.webp', 'a/2.webp'])).toBe(true);
    expect(from).toHaveBeenCalledExactlyOnceWith('post-photos');
    expect(store.remove).toHaveBeenCalledExactlyOnceWith(['a/1.webp', 'a/2.webp']);
    expect(clearImageCopies).toHaveBeenCalledExactlyOnceWith([
      'post-photos/a/1.webp',
      'post-photos/a/2.webp',
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('waits for the files and not for the copies, which are cleared all the same', async () => {
    const clearing = new Promise<boolean>(() => {});
    vi.mocked(clearImageCopies).mockReturnValueOnce(clearing);
    store.remove.mockResolvedValueOnce({ data: [{ name: 'a/1.webp' }] });
    expect(await deleteFiles(client, 'post-photos', ['a/1.webp'])).toBe(true);
    expect(after).toHaveBeenCalledExactlyOnceWith(clearing);
  });

  it('leaves the copies of a file it may not delete, and says that it is still there', async () => {
    store.remove.mockResolvedValueOnce({ data: [{ name: 'a/1.webp' }] });
    expect(await deleteFiles(client, 'avatars', ['a/1.webp', 'b/1.webp'])).toBe(false);
    expect(clearImageCopies).toHaveBeenCalledExactlyOnceWith(['avatars/a/1.webp']);
    expect(log).toHaveBeenCalledOnce();
  });

  it('clears all of them without an answer: they can be gone', async () => {
    store.remove.mockResolvedValueOnce({ data: null, error: new Error('Not now.') });
    expect(await deleteFiles(client, 'avatars', ['a/1.webp'])).toBe(false);
    expect(clearImageCopies).toHaveBeenCalledExactlyOnceWith(['avatars/a/1.webp']);
    expect(log).toHaveBeenCalledOnce();
  });

  it('asks for nothing when there is nothing to delete', async () => {
    expect(await deleteFiles(client, 'post-photos', [])).toBe(true);
    expect(store.remove).not.toHaveBeenCalled();
    expect(clearImageCopies).not.toHaveBeenCalled();
  });
});

describe('filesUnder', () => {
  const folders: Record<string, { id: string | null; name: string; updated_at?: string }[]> = {
    r: [{ id: null, name: 'reels' }],
    'r/reels': [
      { id: null, name: 'a' },
      { id: null, name: 'b' },
    ],
    'r/reels/a': [
      { id: '1', name: '1.mp4', updated_at: '2027-01-03T12:00:00Z' },
      { id: '2', name: '1.jpg', updated_at: '2027-01-03T12:00:01Z' },
    ],
    'r/reels/b': [{ id: '3', name: '2.jpg', updated_at: '2027-01-03T12:00:02Z' }],
  };

  it('finds the files in every folder inside', async () => {
    store.list.mockImplementation((folder: string) => Promise.resolve({ data: folders[folder] }));
    expect(await filesUnder(client, 'removed-content', 'r')).toEqual([
      { file: 'removed-content/r/reels/a/1.mp4', since: '2027-01-03T12:00:00Z' },
      { file: 'removed-content/r/reels/a/1.jpg', since: '2027-01-03T12:00:01Z' },
      { file: 'removed-content/r/reels/b/2.jpg', since: '2027-01-03T12:00:02Z' },
    ]);
  });

  it('throws when one of them can’t be read', async () => {
    store.list.mockImplementation((folder: string) =>
      Promise.resolve(
        folder.endsWith('b') ? { data: null, error: new Error() } : { data: folders[folder] },
      ),
    );
    await expect(filesUnder(client, 'removed-content', 'r')).rejects.toThrow();
  });
});
