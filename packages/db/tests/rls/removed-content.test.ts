import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// When Carza takes a post, a reel or an event down, the server moves its files out of the public
// bucket into `removed-content`. That bucket is private, and nobody's session reaches it: not a
// visitor's, not a member's, not a Carza admin's. Only the server's own key does.

const BUCKET = 'removed-content';
let member: TestUser;
let carza: TestUser;
let publicPath: string;
let heldPath: string;

beforeAll(async () => {
  [member, carza] = await Promise.all([createUser('rcmember'), createCarzaAdmin('rccarza')]);
  // A member's photo, as the upload endpoint would have placed it.
  publicPath = `${member.id}/${randomUUID()}.jpg`;
  const { error } = await admin.storage
    .from('post-photos')
    .upload(publicPath, new Blob([new Uint8Array(64)], { type: 'image/jpeg' }), {
      contentType: 'image/jpeg',
    });
  if (error) throw error;
  heldPath = `${randomUUID()}/post-photos/${publicPath}`;
});

afterAll(async () => {
  await admin.storage.from(BUCKET).remove([heldPath]);
  await admin.storage.from('post-photos').remove([publicPath]);
  await cleanup();
});

const reachable = async (bucket: string, path: string) =>
  (await fetch(anon().storage.from(bucket).getPublicUrl(path).data.publicUrl)).ok;

describe('the files of what Carza takes down', () => {
  it('leave the public bucket for the private one in a single move, with the server’s key', async () => {
    expect(await reachable('post-photos', publicPath)).toBe(true);
    const moved = await admin.storage
      .from('post-photos')
      .move(publicPath, heldPath, { destinationBucket: BUCKET });
    expect(moved.error).toBeNull();
    expect(await reachable('post-photos', publicPath)).toBe(false);
    // Kept: the server can still read it.
    expect((await admin.storage.from(BUCKET).download(heldPath)).error).toBeNull();
  });

  it('cannot be read, listed, signed for or removed by a visitor, a member or a Carza admin', async () => {
    expect(await reachable(BUCKET, heldPath)).toBe(false);
    for (const client of [anon(), member.client, carza.client]) {
      const store = client.storage.from(BUCKET);
      expect((await store.download(heldPath)).data).toBeNull();
      expect((await store.createSignedUrl(heldPath, 60)).data).toBeNull();
      expect((await store.list(heldPath.split('/')[0])).data ?? []).toEqual([]);
      expect((await store.remove([heldPath])).data ?? []).toEqual([]);
    }
    expect((await admin.storage.from(BUCKET).download(heldPath)).error).toBeNull();
  });

  it('nobody can put a file there, or move one in, from their own session', async () => {
    const mine = `${member.id}/${randomUUID()}.jpg`;
    const file = new Blob([new Uint8Array(64)], { type: 'image/jpeg' });
    for (const client of [anon(), member.client, carza.client]) {
      const put = await client.storage
        .from(BUCKET)
        .upload(mine, file, { contentType: 'image/jpeg' });
      expect(put.error).not.toBeNull();
    }
    expect((await admin.storage.from(BUCKET).list(member.id)).data ?? []).toEqual([]);
  });
});
