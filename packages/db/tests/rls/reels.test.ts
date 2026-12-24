import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admin,
  anon,
  cleanup,
  createUser,
  uploadInPieces,
  uploadViaReservation,
  type TestUser,
} from './helpers';

let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
});
afterAll(cleanup);

const reelRow = (owner: string, extra: Record<string, unknown> = {}) => ({
  video_path: `${owner}/${randomUUID()}.mp4`,
  poster_path: `${owner}/${randomUUID()}.webp`,
  width: 1080,
  height: 1920,
  duration_seconds: 14.5,
  caption: 'Cold start',
  ...extra,
});

async function createReel(user: TestUser) {
  const { data, error } = await user.client
    .from('reels')
    .insert(reelRow(user.id))
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

describe('reels', () => {
  it('are public and always posted as the signed-in user', async () => {
    const r = await createReel(alice);
    expect(r.author_id).toBe(alice.id);
    expect((await anon().from('reels').select('id').eq('id', r.id)).data).toHaveLength(1);
  });

  it('reject files outside the author’s folder, long videos and forged fields', async () => {
    const tries = [
      reelRow(bob.id),
      reelRow(alice.id, { poster_path: `${bob.id}/${randomUUID()}.webp` }),
      reelRow(alice.id, { duration_seconds: 200 }),
      reelRow(alice.id, { video_path: `${alice.id}/${randomUUID()}.exe` }),
      reelRow(alice.id, { like_count: 100 }),
      reelRow(alice.id, { others_like_count: 100 }),
      reelRow(alice.id, { author_id: bob.id }),
    ];
    for (const row of tries) {
      expect(
        (await alice.client.from('reels').insert(row)).error,
        JSON.stringify(row),
      ).not.toBeNull();
    }
    expect((await anon().from('reels').insert(reelRow(alice.id))).error).not.toBeNull();
  });

  it('take a reel of three minutes, and no longer', async () => {
    const threeMinutes = await alice.client
      .from('reels')
      .insert(reelRow(alice.id, { duration_seconds: 180.4 }))
      .select('duration_seconds')
      .single();
    expect(threeMinutes.error).toBeNull();
    const longer = await alice.client
      .from('reels')
      .insert(reelRow(alice.id, { duration_seconds: 181.5 }));
    expect(longer.error?.code).toBe('23514');
  });

  it('only the author can delete, and nobody can edit', async () => {
    const r = await createReel(alice);
    const { data: edited } = await alice.client
      .from('reels')
      .update({ caption: 'x' })
      .eq('id', r.id)
      .select();
    expect(edited ?? []).toEqual([]);
    expect((await bob.client.from('reels').delete().eq('id', r.id).select()).data).toEqual([]);
    expect((await alice.client.from('reels').delete().eq('id', r.id).select()).data).toHaveLength(
      1,
    );
  });

  it('likes count once and only as yourself', async () => {
    const r = await createReel(alice);
    expect((await bob.client.from('reel_likes').insert({ reel_id: r.id })).error).toBeNull();
    expect((await bob.client.from('reel_likes').insert({ reel_id: r.id })).error).not.toBeNull();
    expect(
      (await alice.client.from('reel_likes').insert({ reel_id: r.id, user_id: bob.id })).error,
    ).not.toBeNull();
    const count = async () =>
      (await anon().from('reels').select('like_count').eq('id', r.id).single()).data?.like_count;
    expect(await count()).toBe(1);
    await bob.client.from('reel_likes').delete().eq('reel_id', r.id).eq('user_id', bob.id);
    expect(await count()).toBe(0);
  });

  // Trending ranks by others_like_count (Mahdy, 2026-12-21: "Don't count a member's own like").
  it('count apart from the author’s own, which only the shown count takes', async () => {
    const r = await createReel(alice);
    const counts = async () =>
      (await anon().from('reels').select('like_count, others_like_count').eq('id', r.id).single())
        .data;
    expect((await alice.client.from('reel_likes').insert({ reel_id: r.id })).error).toBeNull();
    expect(await counts()).toEqual({ like_count: 1, others_like_count: 0 });
    expect((await bob.client.from('reel_likes').insert({ reel_id: r.id })).error).toBeNull();
    expect(await counts()).toEqual({ like_count: 2, others_like_count: 1 });
    await alice.client.from('reel_likes').delete().eq('reel_id', r.id).eq('user_id', alice.id);
    expect(await counts()).toEqual({ like_count: 1, others_like_count: 1 });
    await bob.client.from('reel_likes').delete().eq('reel_id', r.id).eq('user_id', bob.id);
    expect(await counts()).toEqual({ like_count: 0, others_like_count: 0 });
  });
});

describe('reel uploads', () => {
  it('accept videos only in the reels bucket, in your own folder', async () => {
    const video = new Blob([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])], {
      type: 'video/mp4',
    });
    const mine = await uploadViaReservation(alice, 'reels', alice.id, video);
    expect(mine.error).toBeNull();
    expect(mine.path).toMatch(new RegExp(`^${alice.id}/.+\\.mp4$`));
    expect((await uploadViaReservation(alice, 'reels', bob.id, video)).error).not.toBeNull();
    expect(
      (await uploadViaReservation(alice, 'post-photos', alice.id, video)).error,
    ).not.toBeNull();
  });
});

describe('big reels', () => {
  it('a video over the old 50 MB cap uploads, and the bucket takes up to 1 GB', async () => {
    // Zeroes will do: Storage checks the declared type and the size, not what is inside.
    const big = new Blob([new Uint8Array(60 * 1024 * 1024)], { type: 'video/mp4' });
    const upload = await uploadViaReservation(alice, 'reels', alice.id, big);
    expect(upload.error).toBeNull();
    const { data: bucket } = await admin.storage.getBucket('reels');
    expect(bucket?.file_size_limit).toBe(1024 * 1024 * 1024);
  });

  // A cover shares the bucket with its video, and a bucket has one size limit. A cover's slot is counted
  // as a photo (200 an hour, not a video's 10), so it must never hold more than a photo's worth.
  it('a cover image stays small, whatever the bucket takes', async () => {
    const cover = new Blob([new Uint8Array(300 * 1024)], { type: 'image/webp' });
    expect((await uploadViaReservation(alice, 'reels', alice.id, cover)).error).toBeNull();

    const big = new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/webp' });
    const refused = await uploadViaReservation(alice, 'reels', alice.id, big);
    expect(refused.error).not.toBeNull();
    expect((await admin.storage.from('reels').exists(refused.path!)).data).toBe(false);
  });

  it('a cover image stays small through the door big files use too', async () => {
    const big = new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/webp' });
    const { data: path } = await alice.client.rpc('reserve_upload', {
      p_bucket: 'reels',
      p_target_id: alice.id,
      p_content_type: big.type,
    });
    const signed = await admin.storage.from('reels').createSignedUploadUrl(path!);
    const sent = await uploadInPieces('reels', path!, signed.data!.token, big);
    // Storage may refuse when the upload is announced or when it is finished: either way nothing is kept.
    expect(sent.created === 201 && sent.finished === 204).toBe(false);
    expect((await admin.storage.from('reels').exists(path!)).data).toBe(false);

    // The same door, with a video's slot, is the one a big reel comes through.
    const clip = new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'video/mp4' });
    const { data: videoPath } = await alice.client.rpc('reserve_upload', {
      p_bucket: 'reels',
      p_target_id: alice.id,
      p_content_type: clip.type,
    });
    const videoSlot = await admin.storage.from('reels').createSignedUploadUrl(videoPath!);
    expect(await uploadInPieces('reels', videoPath!, videoSlot.data!.token, clip)).toEqual({
      created: 201,
      finished: 204,
    });
    expect((await admin.storage.from('reels').exists(videoPath!)).data).toBe(true);

    // Nor does a stored video become a "cover" afterwards: not by a move, not by a copy, even for the
    // server's own key. (Members can do neither: they have no insert or update rights on these files.)
    const asCover = `${alice.id}/${randomUUID()}.jpg`;
    expect((await admin.storage.from('reels').move(videoPath!, asCover)).error).not.toBeNull();
    expect((await admin.storage.from('reels').copy(videoPath!, asCover)).error).not.toBeNull();
    expect((await admin.storage.from('reels').exists(asCover)).data).toBe(false);
    expect((await admin.storage.from('reels').exists(videoPath!)).data).toBe(true);
    await admin.storage.from('reels').remove([videoPath!]);
  });
});

describe('reel comments and views', () => {
  it('count comments, keep them out of the feed, and count each viewer once', async () => {
    const r = await createReel(alice);
    const { error } = await bob.client.from('posts').insert({ body: 'Clean!', reel_id: r.id });
    expect(error).toBeNull();
    const { data: reel } = await anon()
      .from('reels')
      .select('comment_count')
      .eq('id', r.id)
      .single();
    expect(reel?.comment_count).toBe(1);
    const { data: feed } = await anon()
      .from('posts')
      .select('id')
      .is('reply_to_id', null)
      .is('reel_id', null)
      .eq('author_id', bob.id);
    expect(feed).toHaveLength(0);
    // A comment can't also be a reply or an event post.
    expect(
      (await bob.client.from('posts').insert({ body: 'x', reel_id: r.id, reply_to_id: r.id }))
        .error,
    ).not.toBeNull();

    await bob.client.rpc('record_reel_view', { p_reel_id: r.id });
    await bob.client.rpc('record_reel_view', { p_reel_id: r.id });
    // Guests can't add views, however many ids they make up.
    const { error: guestError } = await anon().rpc('record_reel_view', {
      p_reel_id: r.id,
      p_guest_id: randomUUID(),
    });
    expect(guestError).not.toBeNull();
    const { data: viewed } = await anon()
      .from('reels')
      .select('view_count')
      .eq('id', r.id)
      .single();
    expect(viewed?.view_count).toBe(1);
    // Counters are never client-set.
    await alice.client
      .from('reels')
      .update({ view_count: 9999 } as never)
      .eq('id', r.id);
    const { data: still } = await anon().from('reels').select('view_count').eq('id', r.id).single();
    expect(still?.view_count).toBe(1);
  });
});
