import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// When Carza takes a post, a reel or an event down, its files go too. The files sit in the member's
// own folder of a public bucket, where only the member could remove them: Carza's admins can as well,
// and nobody else.

let member: TestUser;
let other: TestUser;
let carza: TestUser;

beforeAll(async () => {
  [member, other, carza] = await Promise.all([
    createUser('rfmember'),
    createUser('rfother'),
    createCarzaAdmin('rfcarza'),
  ]);
});
afterAll(cleanup);

const BUCKETS = [
  ['post-photos', 'jpg', 'image/jpeg'],
  ['reels', 'mp4', 'video/mp4'],
] as const;

/** Puts a small file in the member's folder, as the upload endpoint would, and gives its path. */
async function place(bucket: string, ext: string, contentType: string) {
  const path = `${member.id}/${randomUUID()}.${ext}`;
  const { error } = await admin.storage
    .from(bucket)
    .upload(path, new Blob([new Uint8Array(64)], { type: contentType }), { contentType });
  if (error) throw error;
  return path;
}

const exists = async (bucket: string, path: string) =>
  ((await admin.storage.from(bucket).list(member.id)).data ?? []).some(
    (f) => `${member.id}/${f.name}` === path,
  );

describe('the files of what Carza takes down', () => {
  it.each(BUCKETS)('in %s: another member cannot remove them', async (bucket, ext, type) => {
    const path = await place(bucket, ext, type);
    const tried = await other.client.storage.from(bucket).remove([path]);
    expect(tried.data ?? []).toEqual([]);
    expect(await exists(bucket, path)).toBe(true);
    await admin.storage.from(bucket).remove([path]);
  });

  it.each(BUCKETS)('in %s: a Carza admin removes them', async (bucket, ext, type) => {
    const path = await place(bucket, ext, type);
    const removed = await carza.client.storage.from(bucket).remove([path]);
    expect(removed.error).toBeNull();
    expect(removed.data).toHaveLength(1);
    expect(await exists(bucket, path)).toBe(false);
  });

  it('a Carza admin’s reach stops at those two buckets', async () => {
    const path = `${member.id}/${randomUUID()}.jpg`;
    const placed = await admin.storage
      .from('avatars')
      .upload(path, new Blob([new Uint8Array(64)], { type: 'image/jpeg' }), {
        contentType: 'image/jpeg',
      });
    expect(placed.error).toBeNull();
    const tried = await carza.client.storage.from('avatars').remove([path]);
    expect(tried.data ?? []).toEqual([]);
    expect(((await admin.storage.from('avatars').list(member.id)).data ?? []).length).toBe(1);
    await admin.storage.from('avatars').remove([path]);
  });
});
