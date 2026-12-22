import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS, type FeedCursor } from '@carza/shared';
import { getFeed } from '../../src/queries/feed';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

let alice: TestUser;
let bob: TestUser;
let bobName: string;

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
  const { data } = await admin.from('profiles').select('username').eq('id', bob.id).single();
  bobName = data!.username;
});
afterAll(cleanup);

describe('feed tags, mentions and ranking', () => {
  it('extracts tags from the body; clients can’t set them', async () => {
    const forged = await alice.client
      .from('posts')
      .insert({ body: 'spam', tags: ['spam'] } as never);
    expect(forged.error?.code).toBe('42501');

    const { data: post } = await alice.client
      .from('posts')
      .insert({ body: 'Cars and coffee #E46 #e46 #carsAndCoffee#no x#no #1bad' })
      .select('tags')
      .single();
    expect(post!.tags).toEqual(['e46', 'carsandcoffee']);
    const { data: found } = await anon().from('posts').select('id').contains('tags', ['e46']);
    expect(found!.length).toBeGreaterThan(0);
  });

  it('notifies people you @mention, but not yourself or across a block', async () => {
    await alice.client.from('posts').insert({ body: `Great meet with @${bobName.toUpperCase()}!` });
    const { data: rows } = await bob.client
      .from('notifications')
      .select('data')
      .eq('type', 'mention');
    expect(rows).toHaveLength(1);
    expect(rows![0]?.data).toMatchObject({ actor_id: alice.id });

    await bob.client.from('blocks').insert({ blocked_id: alice.id });
    await alice.client.from('posts').insert({ body: `Hey @${bobName}` });
    const { data: after } = await bob.client
      .from('notifications')
      .select('id')
      .eq('type', 'mention');
    expect(after).toHaveLength(1);
    await bob.client.from('blocks').delete().eq('blocked_id', alice.id);
  });

  it('ranks For you without showing blocked people or reel comments', async () => {
    const { data: post } = await bob.client
      .from('posts')
      .insert({ body: 'Bob’s build #ranked' })
      .select('id')
      .single();
    const ids = async (user: TestUser) => {
      const { data, error } = await user.client.rpc('for_you_feed', { p_limit: 50 });
      if (error) throw error;
      return data.map((p) => p.id);
    };
    expect(await ids(alice)).toContain(post!.id);
    await alice.client.from('blocks').insert({ blocked_id: bob.id });
    expect(await ids(alice)).not.toContain(post!.id);
    await alice.client.from('blocks').delete().eq('blocked_id', bob.id);

    const { data: guest } = await anon().rpc('for_you_feed', { p_limit: 50 });
    expect(guest!.map((p) => p.id)).toContain(post!.id);
    expect(guest!.every((p) => p.reply_to_id === null && p.reel_id === null)).toBe(true);
  });

  it('lists trending tags', async () => {
    const { data, error } = await anon().rpc('trending_tags');
    expect(error).toBeNull();
    expect(data!.map((t) => t.tag)).toContain('e46');
  });
});

// Reels in Community's feed (the owner, 2026-12-22), through the query the app uses: For You and
// Following answer with posts and reels in one order, a reel shaped as a post with a video.
describe('posts and reels in one feed', () => {
  const photo = (author: string) => [
    { path: `${author}/${randomUUID()}.jpg`, width: 800, height: 600 },
  ];
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  /** Straight into the table, for what a member can't choose: when it was made, and its counts. */
  async function made(author: TestUser, kind: 'post' | 'reel', fields: Record<string, unknown>) {
    const id: string = randomUUID();
    const { error } =
      kind === 'post'
        ? await admin.from('posts').insert({ id, author_id: author.id, body: 'A post', ...fields })
        : await admin.from('reels').insert({
            id,
            author_id: author.id,
            video_path: `${author.id}/${randomUUID()}.mp4`,
            poster_path: `${author.id}/${randomUUID()}.webp`,
            width: 1080,
            height: 1920,
            duration_seconds: 9,
            caption: 'A reel',
            ...fields,
          });
    if (error) throw error;
    return id;
  }

  const forYou = async (client: TestUser['client'], viewerId: string | null, reels = true) =>
    (await getFeed(client, { feed: 'for-you', before: null, beforeId: null }, viewerId, reels))
      .posts;
  const ids = (posts: { id: string }[]) => posts.map((p) => p.id);

  it('For You has reels among the posts, for guests too, and none when they aren’t asked for', async () => {
    const post = await made(bob, 'post', {});
    const reel = await made(bob, 'reel', { caption: 'Cold start' });
    const { data: comment } = await alice.client
      .from('posts')
      .insert({ body: 'That sound', reel_id: reel })
      .select('id')
      .single();
    await alice.client.from('reel_likes').insert({ reel_id: reel });

    const seen = await forYou(alice.client, alice.id);
    expect(ids(seen)).toEqual(expect.arrayContaining([post, reel]));
    expect(ids(seen)).not.toContain(comment!.id);
    expect(seen.find((p) => p.id === post)?.video).toBeNull();
    expect(seen.find((p) => p.id === reel)).toMatchObject({
      body: 'Cold start',
      author: { id: bob.id },
      liked: true,
      likeCount: 1,
      replyCount: 1,
      video: { width: 1080, height: 1920 },
    });

    expect(ids(await forYou(anon(), null))).toEqual(expect.arrayContaining([post, reel]));
    const postsOnly = await forYou(alice.client, alice.id, false);
    expect(ids(postsOnly)).toContain(post);
    expect(postsOnly.every((p) => p.video === null)).toBe(true);
  });

  it('a block takes reels out of For You both ways', async () => {
    const theirs = await made(bob, 'reel', {});
    const hers = await made(alice, 'reel', {});
    await alice.client.from('blocks').insert({ blocked_id: bob.id });
    // The order itself leaves them out, not only the reading of them afterwards.
    const order = async (user: TestUser) =>
      ids((await user.client.rpc('for_you_items', { p_limit: 50 })).data ?? []);
    expect(await order(alice)).not.toContain(theirs);
    expect(await order(bob)).not.toContain(hers);
    await alice.client.from('blocks').delete().eq('blocked_id', bob.id);
    expect(await order(alice)).toContain(theirs);
  });

  it('a reel ranks as a post with a photo does, its comments counted as replies', async () => {
    const created_at = minutesAgo(60);
    const plain = await made(bob, 'post', { created_at });
    const likedReel = await made(bob, 'reel', { created_at, like_count: 1 });
    const words = await made(bob, 'post', { created_at, like_count: 3 });
    const pictured = await made(bob, 'post', { created_at, like_count: 3, photos: photo(bob.id) });
    const talkedAbout = await made(bob, 'reel', { created_at, comment_count: 2 });
    // Its picture is what puts a reel with one like fewer over a post of words.
    const wellLikedWords = await made(bob, 'post', { created_at, like_count: 10 });
    const wellLikedReel = await made(bob, 'reel', { created_at, like_count: 9 });
    const mine = [plain, likedReel, words, pictured, talkedAbout, wellLikedWords, wellLikedReel];
    const order = ids((await anon().rpc('for_you_items', { p_limit: 50 })).data ?? []);
    expect(order.filter((id) => mine.includes(id))).toEqual([
      wellLikedReel,
      wellLikedWords,
      talkedAbout,
      pictured,
      words,
      likedReel,
      plain,
    ]);
  });

  it('people near the viewer rank higher, by the city their profile shows and not their own ZIP', async () => {
    const [near, far] = [await createUser('near'), await createUser('far')];
    const home = (user: TestUser, postal_code: string) =>
      admin.from('profile_private').update({ postal_code }).eq('user_id', user.id);
    // Austin, a ZIP across town, and Houston, 150 miles off.
    for (const [user, zip] of [
      [alice, '78701'],
      [near, '78745'],
      [far, '77002'],
    ] as const)
      expect((await home(user, zip)).error).toBeNull();
    const nearby = await made(near, 'post', { created_at: minutesAgo(30) });
    // A minute newer, so first for anyone who isn't near either of them.
    const away = await made(far, 'post', { created_at: minutesAgo(29) });
    const orders = async (client: TestUser['client']) => {
      const mine = (found: { id: string }[] | null) =>
        ids(found ?? []).filter((id) => [nearby, away].includes(id));
      return [
        mine((await client.rpc('for_you_items', { p_limit: 50 })).data),
        mine((await client.rpc('for_you_feed', { p_limit: 50 })).data),
      ];
    };
    const nearFirst = [nearby, away];
    const newestFirst = [away, nearby];
    expect(await orders(alice.client)).toEqual([nearFirst, nearFirst]);
    expect(await orders(anon())).toEqual([newestFirst, newestFirst]);

    // The saved home itself doesn't count: only what the profile shows does.
    const { data: there } = await admin
      .from('profile_private')
      .select('location')
      .eq('user_id', far.id)
      .single();
    await admin
      .from('profile_private')
      .update({ location: there!.location })
      .eq('user_id', near.id);
    expect(await orders(alice.client)).toEqual([nearFirst, nearFirst]);
    await admin.from('profile_private').update({ postal_code: null }).eq('user_id', alice.id);
    expect(await orders(alice.client)).toEqual([newestFirst, newestFirst]);
  });

  it('the For You of builds from before reels has the same posts in the same order', async () => {
    await made(bob, 'reel', { like_count: 5 });
    for (const client of [alice.client, anon()]) {
      const { data: items } = await client.rpc('for_you_items', { p_limit: 10, p_reels: false });
      const { data: posts } = await client.rpc('for_you_feed', { p_limit: 10 });
      expect(ids(posts!)).toEqual(ids(items!));
      const { data: later } = await client.rpc('for_you_feed', { p_offset: 3, p_limit: 4 });
      expect(ids(later!)).toEqual(ids(items!).slice(3, 7));
    }
  });

  it('Following goes through both by date, a page at a time, and is only who you follow and you', async () => {
    const [carol, dave] = [await createUser('carol'), await createUser('dave')];
    await carol.client.from('follows').insert({ followee_id: dave.id });
    const at = new Map<string, string>();
    const add = async (author: TestUser, kind: 'post' | 'reel', created_at: string) =>
      at.set(await made(author, kind, { created_at }), created_at);
    await add(dave, 'post', minutesAgo(8));
    await add(dave, 'reel', minutesAgo(7));
    await add(carol, 'reel', minutesAgo(6));
    await add(dave, 'post', minutesAgo(5));
    const together = minutesAgo(1);
    await add(dave, 'reel', together);
    await add(dave, 'post', together);
    // Alice isn't followed.
    await made(alice, 'reel', { created_at: minutesAgo(3) });
    // Newest first; two made at the same moment by their ids.
    const expected = [...at]
      .toSorted(([a, atA], [b, atB]) => atB.localeCompare(atA) || b.localeCompare(a))
      .map(([id]) => id);

    // One to a page, so that the two made together are on different pages.
    const pages: string[] = [];
    let last: string | undefined;
    for (let page = 0; page < expected.length; page++) {
      const { data, error } = await carol.client.rpc('following_items', {
        p_limit: 1,
        p_before: last && at.get(last),
        p_before_id: last,
      });
      if (error) throw error;
      pages.push(...ids(data));
      last = pages.at(-1);
    }
    expect(pages).toEqual(expected);

    const { posts } = await getFeed(
      carol.client,
      { feed: 'following', before: null, beforeId: null },
      carol.id,
      true,
    );
    expect(ids(posts)).toEqual(expected);
    const { data: postsOnly } = await carol.client.rpc('following_items', { p_reels: false });
    expect(postsOnly!.every((item) => item.kind === 'post')).toBe(true);
    expect((await anon().rpc('following_items', {})).error?.code).toBe('42501');
  });

  it('getFeed hands on where the next page starts, until there is nothing more', async () => {
    const erin = await createUser('erin');
    const own: string[] = [];
    for (let n = 1; n <= LIMITS.feedPageSize + 1; n++)
      own.push(await made(erin, n % 2 ? 'reel' : 'post', { created_at: minutesAgo(n) }));
    const page = (cursor: FeedCursor) => getFeed(erin.client, cursor, erin.id, true);

    const first = await page({ feed: 'following', before: null, beforeId: null });
    expect(ids(first.posts)).toEqual(own.slice(0, -1));
    expect(first.next).toMatchObject({ feed: 'following', beforeId: own.at(-2) });
    const second = await page(first.next!);
    expect(ids(second.posts)).toEqual(own.slice(-1));
    expect(second.next).toBeNull();

    const top = await page({ feed: 'for-you', before: null, beforeId: null });
    expect(top.posts).toHaveLength(LIMITS.feedPageSize);
    expect(top.next).toMatchObject({ feed: 'for-you', offset: LIMITS.feedPageSize });
    const more = ids((await page(top.next!)).posts);
    expect(more.length).toBeGreaterThan(0);
    expect(ids(top.posts).filter((id) => more.includes(id))).toEqual([]);
  });
});
