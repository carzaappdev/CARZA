import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTrendingPosts } from '../../src/queries/posts';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// Community's Trending row (Mahdy's design, 2026-12-18): top-level posts with photos from the last two
// weeks, the most liked first, one per person, and nothing the viewer may not see.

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

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
  carol = await createUser('carol');
});
afterAll(cleanup);

describe('trending posts', () => {
  it('ranks recent photo posts by likes, one per person, leaving out text, replies, old posts and blocked people', async () => {
    const liked = await post(alice, { photos: photos(alice) });
    const second = await post(alice, { photos: photos(alice) });
    const plain = await post(bob, { photos: photos(bob) });
    const text = await post(alice, {});
    const reply = await post(bob, { photos: photos(bob), reply_to_id: liked });
    const old = await post(bob, { photos: photos(bob) });
    const aged = await admin
      .from('posts')
      .update({ created_at: new Date(Date.now() - 20 * 86_400_000).toISOString() })
      .eq('id', old);
    expect(aged.error).toBeNull();
    for (const id of [liked, text, old])
      for (const user of [bob, carol]) {
        const { error } = await user.client.from('post_likes').insert({ post_id: id });
        expect(error).toBeNull();
      }

    const ids = (await getTrendingPosts(anon())).map((p) => p.id);
    expect(ids.length).toBeLessThanOrEqual(5);
    expect(ids).toContain(liked);
    expect(ids).not.toContain(second);
    expect(ids).not.toContain(text);
    expect(ids).not.toContain(reply);
    expect(ids).not.toContain(old);
    if (ids.includes(plain)) expect(ids.indexOf(liked)).toBeLessThan(ids.indexOf(plain));

    // Someone who blocked Alice doesn't see her post trend.
    const blocked = await carol.client.from('blocks').insert({ blocked_id: alice.id });
    expect(blocked.error).toBeNull();
    const carols = (await getTrendingPosts(carol.client)).map((p) => p.id);
    expect(carols).not.toContain(liked);
  });
});
