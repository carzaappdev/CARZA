import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFilesInUse, getFilesTakenDown, getMissingFiles } from '@carza/db';
import { dropFromBackup, getBackup, putFilesBack, runBackup } from './backup';
import { sendLoggedEmail } from './email';
import * as r2 from './r2';

/** Storage and the backup, each file with its content, and which files something on Carza uses. */
const world = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  /** Files that are gone though storage still lists them. */
  lost: new Set<string>(),
  kept: new Map<string, { body: string; since: number }>(),
  used: [] as string[],
  /** What Carza took down. */
  down: [] as string[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/env/client', () => ({ clientEnv: {} }));
vi.mock('@/lib/email', () => ({ sendLoggedEmail: vi.fn() }));
vi.mock('@carza/db', () => ({
  getFilesInUse: vi.fn(),
  getFilesTakenDown: vi.fn(),
  getMissingFiles: vi.fn(),
}));
vi.mock('@/lib/r2', () => {
  const { kept } = world;
  const text = (body: BodyInit) => new Response(body).text();
  const etag = (key: string) => `"${kept.get(key)?.since}"`;
  return {
    r2Ready: vi.fn(() => true),
    listKept: vi.fn((prefix: string) =>
      Promise.resolve(
        new Map(
          [...kept]
            .filter(([key]) => key.startsWith(prefix))
            .map(([key, { body, since }]) => [key, { bytes: body.length, since }]),
        ),
      ),
    ),
    keep: vi.fn(async (key: string, body: BodyInit, headers: Record<string, string>) => {
      const content = await text(body);
      if (headers['if-none-match'] && kept.has(key)) return false;
      if (headers['if-match'] && headers['if-match'] !== etag(key)) return false;
      kept.set(key, { body: content, since: Date.now() });
      return true;
    }),
    getKept: vi.fn((key: string) => {
      const file = kept.get(key);
      return Promise.resolve(
        file ? new Response(file.body, { headers: { etag: etag(key) } }) : null,
      );
    }),
    dropKept: vi.fn((key: string) => Promise.resolve(kept.delete(key))),
    moveKept: vi.fn((from: string, to: string) => {
      kept.set(to, { body: kept.get(from)?.body ?? '', since: Date.now() });
      return Promise.resolve(kept.delete(from));
    }),
  };
});
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        download: (path: string) => ({
          asStream: () => {
            const file = `${bucket}/${path}`;
            const body = world.lost.has(file) ? undefined : world.stored.get(file);
            return Promise.resolve(
              body === undefined
                ? { data: null, error: new Error('Object not found') }
                : { data: new Response(body).body, error: null },
            );
          },
        }),
        exists: (path: string) => Promise.resolve({ data: world.stored.has(`${bucket}/${path}`) }),
        upload: async (path: string, body: BodyInit) => {
          world.stored.set(`${bucket}/${path}`, await new Response(body).text());
          world.lost.delete(`${bucket}/${path}`);
          return { error: null };
        },
        remove: (paths: string[]) => {
          for (const path of paths) world.stored.delete(`${bucket}/${path}`);
          return Promise.resolve({ error: null });
        },
      }),
    },
  }),
}));

const DAY = 86_400_000;
const inBackup = vi.mocked(r2.keep).getMockImplementation() as typeof r2.keep;
const inUse = () =>
  Promise.resolve(
    world.used.map((file) => ({
      file,
      bytes: world.stored.get(file)?.length ?? null,
      type: 'image/webp',
    })),
  );
const keptFiles = () => [...world.kept.keys()].filter((key) => key !== 'status.json').sort();
/** A day later than the last run, or some other time. */
const later = (time = DAY) => vi.setSystemTime(Date.now() + time);
function store(files: Record<string, string>) {
  for (const [file, body] of Object.entries(files)) world.stored.set(file, body);
  world.used.push(...Object.keys(files));
}

describe('the backup', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:40:00Z') });
    vi.clearAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(r2.r2Ready).mockReturnValue(true);
    vi.mocked(r2.keep).mockImplementation(inBackup);
    vi.mocked(getFilesInUse).mockImplementation(inUse);
    vi.mocked(getFilesTakenDown).mockImplementation(() => Promise.resolve(world.down));
    vi.mocked(getMissingFiles).mockImplementation(async () =>
      (await inUse()).filter(({ bytes }) => bytes === null),
    );
    world.stored.clear();
    world.lost.clear();
    world.kept.clear();
    world.used = [];
    world.down = [];
    store({ 'post-photos/a/1.webp': 'one', 'reels/b/2.mp4': 'a video' });
  });

  it('keeps every file in use, once', async () => {
    world.stored.set('post-photos/a/unused.webp', 'nobody’s');
    await runBackup();
    expect(keptFiles()).toEqual(['files/post-photos/a/1.webp', 'files/reels/b/2.mp4']);
    expect(await getBackup()).toMatchObject({ files: 2, missing: 0, complete: expect.any(String) });

    vi.mocked(r2.keep).mockClear();
    store({ 'avatars/c/3.webp': 'new' });
    await runBackup(); // someone else calls the address
    expect(r2.keep).not.toHaveBeenCalled();
    later();
    await runBackup();
    const saved = vi.mocked(r2.keep).mock.calls.map(([key]) => key);
    expect(saved.filter((key) => key !== 'status.json')).toEqual(['files/avatars/c/3.webp']);
    expect(sendLoggedEmail).not.toHaveBeenCalled();
  });

  it('runs once when it is called twice at the same moment', async () => {
    await Promise.all([runBackup(), runBackup()]);
    expect(getFilesInUse).toHaveBeenCalledTimes(1);
  });

  it('keeps a deleted file a while, in case it went by mistake', async () => {
    await runBackup();
    world.used = ['reels/b/2.mp4'];
    later();
    await runBackup();
    expect(keptFiles()).toEqual(['deleted/post-photos/a/1.webp', 'files/reels/b/2.mp4']);
    later(26 * DAY);
    await runBackup();
    expect(keptFiles()).toHaveLength(2);
    later();
    await runBackup();
    expect(keptFiles()).toEqual(['files/reels/b/2.mp4']);
  });

  it('doesn’t let go of the last copy of a file that is in use again', async () => {
    world.kept.set('deleted/avatars/c/3.webp', { body: 'three', since: 0 });
    world.used.push('avatars/c/3.webp');
    await runBackup();
    expect(await putFilesBack()).toEqual({ back: 1, left: 0 });
  });

  it('goes on past a file that fails, says so once, and tries it again every night', async () => {
    const [failed] = world.used;
    const refuse: typeof r2.keep = (key, ...rest) =>
      key === `files/${failed}` ? Promise.reject(new Error('503')) : inBackup(key, ...rest);
    vi.mocked(r2.keep).mockImplementation(refuse);
    await runBackup();
    expect(keptFiles()).toEqual(['files/reels/b/2.mp4']);
    const done = { complete: expect.any(String), files: 1, failed: [failed] };
    expect(await getBackup()).toMatchObject(done);
    expect(sendLoggedEmail).toHaveBeenCalledTimes(1);

    later();
    await runBackup();
    expect(sendLoggedEmail).toHaveBeenCalledTimes(1);
    // The others are still compared.
    world.kept.set('files/reels/b/2.mp4', { body: 'A VIDEO', since: 0 });
    later();
    await runBackup();
    expect(sendLoggedEmail).toHaveBeenCalledTimes(2);

    vi.mocked(r2.keep).mockImplementation(inBackup);
    later();
    world.kept.delete('files/reels/b/2.mp4');
    await runBackup();
    expect(keptFiles()).toHaveLength(2);
    expect(await getBackup()).toMatchObject({ files: 2, failed: [] });
  });

  it('leaves for the next night what doesn’t fit in one, the largest last', async () => {
    store(
      Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`avatars/${i}`, 'x'.repeat(i + 9)])),
    );
    vi.mocked(r2.keep).mockImplementation(async (key, body, headers) => {
      if (key !== 'status.json') later(4 * 60_000);
      return inBackup(key, body, headers);
    });
    await runBackup();
    expect(keptFiles()).toHaveLength(8);
    expect(keptFiles()).not.toContain('files/avatars/8');
    vi.mocked(r2.keep).mockImplementation(inBackup);
    later();
    await runBackup();
    expect(keptFiles()).toHaveLength(11);
  });

  it('lets go of what is due also on a night with more to copy than it has time for', async () => {
    world.kept.set('files/avatars/unused.webp', { body: 'nobody’s', since: 0 });
    world.kept.set('deleted/avatars/old.webp', { body: 'deleted long ago', since: 0 });
    store({ 'avatars/new.webp': 'a' });
    vi.mocked(r2.keep).mockImplementation((key, ...rest) => {
      if (key !== 'status.json') later(4 * 60_000);
      return inBackup(key, ...rest);
    });
    await runBackup();
    expect(keptFiles().filter((key) => /unused|old/.test(key))).toEqual([
      'deleted/avatars/unused.webp',
    ]);
  });

  it('says so by email when it gets stuck', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.mocked(r2.keep).mockImplementation((key, ...rest) =>
      key === 'files/reels/b/2.mp4' ? new Promise(() => {}) : inBackup(key, ...rest),
    );
    const night = runBackup();
    await vi.advanceTimersByTimeAsync(290_000); // Vercel ends it at 300
    await night;
    expect(sendLoggedEmail).toHaveBeenCalledTimes(1);
    expect(await getBackup()).toMatchObject({ complete: null });
  });

  it('changes nothing when it can’t tell what is in use, or what it has', async () => {
    await runBackup();
    const before = keptFiles();
    vi.mocked(getFilesInUse).mockRejectedValueOnce(new Error('no answer'));
    later();
    await runBackup();
    vi.mocked(r2.listKept).mockRejectedValueOnce(new Error('no answer'));
    later();
    await runBackup();
    expect(keptFiles()).toEqual(before);
    expect(sendLoggedEmail).toHaveBeenCalledTimes(2);
  });

  it('doesn’t keep a file that is deleted or taken down while it is being copied', async () => {
    vi.mocked(r2.keep).mockImplementation(async (key, ...rest) => {
      world.stored.delete('post-photos/a/1.webp');
      return inBackup(key, ...rest);
    });
    await runBackup();
    expect(keptFiles()).toEqual(['files/reels/b/2.mp4']);
  });

  it('notices a copy that isn’t the same as the file', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await runBackup();
    world.kept.set('files/post-photos/a/1.webp', { body: 'eno', since: 0 });
    later();
    await runBackup();
    expect(sendLoggedEmail).toHaveBeenCalledTimes(1);
  });

  it('puts back a file that storage still lists', async () => {
    await runBackup();
    world.lost.add('reels/b/2.mp4');
    expect(await putFilesBack()).toEqual({ back: 1, left: 0 });
    expect(world.lost.size).toBe(0);
  });

  it('doesn’t bring back what is taken down or deleted while it puts files back', async () => {
    await runBackup();
    world.stored.clear();
    vi.mocked(r2.getKept).mockImplementationOnce(() => {
      world.used = ['reels/b/2.mp4'];
      return Promise.resolve(new Response('one'));
    });
    expect(await putFilesBack()).toEqual({ back: 1, left: 0 });
    expect([...world.stored.keys()]).toEqual(['reels/b/2.mp4']);
  });

  it('puts back what storage has lost, also from what was deleted', async () => {
    store({ 'avatars/c/3.webp': 'three', 'avatars/c/4.webp': 'four' });
    await runBackup();
    world.used = world.used.filter((file) => file !== 'avatars/c/3.webp');
    later();
    await runBackup();
    world.used.push('avatars/c/3.webp', 'avatars/c/never-saved.webp');
    world.stored.clear();
    world.stored.set('avatars/c/4.webp', 'four');
    later();
    await runBackup();
    expect(keptFiles()).toHaveLength(4); // a lost file stays in the backup
    expect(await getBackup()).toMatchObject({ missing: 4, restorable: 3 });
    expect(await putFilesBack()).toEqual({ back: 3, left: 1 });
    expect(Object.fromEntries(world.stored)).toEqual({
      'post-photos/a/1.webp': 'one',
      'reels/b/2.mp4': 'a video',
      'avatars/c/3.webp': 'three',
      'avatars/c/4.webp': 'four',
    });
  });

  it('lets go at once of what Carza takes down, and says when it couldn’t', async () => {
    await runBackup();
    world.kept.set('deleted/avatars/c/3.webp', { body: 'three', since: 0 });
    const held = [
      'removed-content/7e1f/post-photos/a/1.webp',
      'removed-content/9a2b/removed-content/7e1f/avatars/c/3.webp', // by a request, after a report
    ];
    expect(await dropFromBackup(held)).toBe(true);
    expect(keptFiles()).toEqual(['files/reels/b/2.mp4']);
    vi.mocked(r2.dropKept).mockRejectedValueOnce(new Error('503'));
    expect(await dropFromBackup(['reels/b/2.mp4'])).toBe(false);
  });

  it('lets go the next night of what was taken down while it couldn’t be reached', async () => {
    await runBackup();
    world.kept.set('deleted/avatars/c/3.webp', { body: 'three', since: Date.now() });
    world.used = ['reels/b/2.mp4'];
    world.down = ['post-photos/a/1.webp', 'avatars/c/3.webp'];
    later();
    await runBackup();
    expect(keptFiles()).toEqual(['files/reels/b/2.mp4']);
  });

  it('says so by email when it can’t let go of something', async () => {
    await runBackup();
    world.down = [world.used.shift() ?? ''];
    vi.mocked(r2.dropKept).mockRejectedValueOnce(new Error('503'));
    later();
    await runBackup();
    expect(sendLoggedEmail).toHaveBeenCalledTimes(1);
  });

  it('does nothing without its settings', async () => {
    vi.mocked(r2.r2Ready).mockReturnValue(false);
    await runBackup();
    expect(await getBackup()).toBeNull();
    expect(await dropFromBackup(['reels/b/2.mp4'])).toBe(true);
    await expect(putFilesBack()).rejects.toThrow('no backup');
    expect(world.kept.size).toBe(0);
    expect(sendLoggedEmail).not.toHaveBeenCalled();
  });
});
