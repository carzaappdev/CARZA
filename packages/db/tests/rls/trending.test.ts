import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRENDING } from '@carza/shared';
import { getTrending } from '../../src/queries/trending';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// Community's Trending carousel (Mahdy, 2026-12-21): posts (with photos or text only) and reels of
// the last 7 days, the most liked first, one per person, 20 at most, and nothing the viewer may not
// see.

let alice: TestUser;
let bob: TestUser;
let carol: TestUser;

const photos = (user: TestUser) => [
  { path: `${user.id}/${crypto.randomUUID()}.jpg`, width: 1200, height: 1500 },
];

async function post(user: TestUser, fields: Record<string, unknown>) {
  const { data, error } = await user.client
    .from('posts')
    .insert({ body: 'Trending test', ...fields } as never)
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

async function reel(user: TestUser) {
  const { data, error } = await user.client
    .from('reels')
    .insert({
      video_path: `${user.id}/${randomUUID()}.mp4`,
      poster_path: `${user.id}/${randomUUID()}.webp`,
      width: 1080,
      height: 1920,
      duration_seconds: 14.5,
      caption: 'Trending test',
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

async function like(users: TestUser[], target: { post?: string; reel?: string }) {
  for (const user of users) {
    const { error } = target.post
      ? await user.client.from('post_likes').insert({ post_id: target.post })
      : await user.client.from('reel_likes').insert({ reel_id: target.reel ?? '' });
    expect(error).toBeNull();
  }
}

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
  carol = await createUser('carol');
});
afterAll(cleanup);

describe('trending', () => {
  it('ranks recent posts, text too, and reels by likes, one per person, leaving out replies, old posts and blocked people', async () => {
    const photo = await post(alice, { photos: photos(alice) });
    const second = await post(alice, { photos: photos(alice) });
    const text = await post(bob, {});
    const reply = await post(bob, { photos: photos(bob), reply_to_id: photo });
    const old = await post(bob, { photos: photos(bob) });
    const aged = await admin
      .from('posts')
      .update({ created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() })
      .eq('id', old);
    expect(aged.error).toBeNull();
    const video = await reel(carol);
    await like([bob, carol], { post: photo });
    await like([carol], { post: text });
    await like([alice, carol], { post: old });
    await like([alice, bob], { reel: video });

    const items = await getTrending(anon());
    expect(items.length).toBeLessThanOrEqual(TRENDING.max);
    const ids = items.map((item) => (item.kind === 'post' ? item.post.id : item.reel.id));
    expect(ids).toContain(photo);
    expect(ids).toContain(text);
    expect(ids).toContain(video);
    expect(items.find((item) => item.kind === 'reel' && item.reel.id === video)).toBeTruthy();
    for (const left of [second, reply, old]) expect(ids).not.toContain(left);
    // As liked as the photo post and newer: first. The text post, liked once, after both.
    expect(ids.indexOf(video)).toBeLessThan(ids.indexOf(photo));
    expect(ids.indexOf(photo)).toBeLessThan(ids.indexOf(text));

    // Someone who blocked Alice doesn't see her post trend, nor she Carol's reel once Carol blocks her.
    const blocked = await carol.client.from('blocks').insert({ blocked_id: alice.id });
    expect(blocked.error).toBeNull();
    const carols = (await getTrending(carol.client)).map((item) =>
      item.kind === 'post' ? item.post.id : item.reel.id,
    );
    expect(carols).not.toContain(photo);
    const alices = (await getTrending(alice.client)).map((item) =>
      item.kind === 'post' ? item.post.id : item.reel.id,
    );
    expect(alices).not.toContain(video);
  });
});
