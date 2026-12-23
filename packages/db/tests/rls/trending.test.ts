import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRENDING } from '@carza/shared';
import { getTrending, type TrendingItem } from '../../src/queries/trending';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// Community's Trending carousel (Mahdy, 2026-12-21): posts with a photo and reels, never a post of
// words only (Mahdy, 2026-12-23), the most liked of the last 7 days first and, where those can't fill
// the row, the most liked older ones after them. Each liked at least once by someone other than its
// author (a member's own like isn't counted), any number from one person, 20 at most, and nothing the
// viewer may not see.

let alice: TestUser;
let bob: TestUser;
let carol: TestUser;

const photos = (user: TestUser) => [
  { path: `${user.id}/${crypto.randomUUID()}.jpg`, width: 1200, height: 1500 },
];

/** A post with a photo, unless `fields` says otherwise. */
async function post(user: TestUser, fields: Record<string, unknown> = {}) {
  const { data, error } = await user.client
    .from('posts')
    .insert({ body: 'Trending test', photos: photos(user), ...fields } as never)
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

const idOf = (item: TrendingItem) => (item.kind === 'post' ? item.post.id : item.reel.id);
const trendingFor = async (client: TestUser['client']) => (await getTrending(client)).map(idOf);

beforeAll(async () => {
  // An older post only shows while the week leaves the row room, and a local database that earlier
  // runs filled with liked posts leaves none.
  const week = Date.now() - TRENDING.days * 86_400_000;
  const thisWeek = (await getTrending(anon())).filter((item) => Date.parse(item.createdAt) >= week);
  expect(
    thisWeek.length,
    'The week already fills Trending: reset the local database (`supabase db reset`) first.',
  ).toBeLessThanOrEqual(TRENDING.max - 6);
  alice = await createUser('alice');
  bob = await createUser('bob');
  carol = await createUser('carol');
});
afterAll(cleanup);

describe('trending', () => {
  it('ranks the week’s photo posts and reels by likes, then older ones, leaving out words only, replies and blocked people', async () => {
    const photo = await post(alice);
    const second = await post(alice);
    const words = await post(bob, { photos: [] });
    const reply = await post(bob, { reply_to_id: photo });
    const old = await post(bob);
    const aged = await admin
      .from('posts')
      .update({ created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() })
      .eq('id', old);
    expect(aged.error).toBeNull();
    const video = await reel(carol);
    await like([bob, carol], { post: photo });
    // Alice likes her second post herself: with Carol's that shows as two likes, and counts as one.
    await like([alice, carol], { post: second });
    await like([alice, carol], { post: words });
    await like([alice, carol], { post: reply });
    await like([alice, carol], { post: old });
    await like([alice, bob], { reel: video });

    const items = await getTrending(anon());
    expect(items.length).toBeLessThanOrEqual(TRENDING.max);
    const ids = items.map(idOf);
    // Alice has two cards: nothing limits a person to one.
    for (const shown of [photo, second, video, old]) expect(ids).toContain(shown);
    expect(items.find((item) => item.kind === 'reel' && item.reel.id === video)).toBeTruthy();
    // A post of words only and a reply stay out however liked.
    for (const left of [words, reply]) expect(ids).not.toContain(left);
    // As liked as the first photo and newer: first. The one liked once by someone else, after both:
    // Alice's own like doesn't lift her second post level with her first (it is the newer of the two).
    expect(ids.indexOf(video)).toBeLessThan(ids.indexOf(photo));
    expect(ids.indexOf(photo)).toBeLessThan(ids.indexOf(second));
    // The older post fills the row after the week's, though it's liked more than some of them, and
    // nothing of the week comes after it.
    expect(ids.indexOf(old)).toBeGreaterThan(ids.indexOf(second));
    const week = Date.now() - TRENDING.days * 86_400_000;
    for (const item of items.slice(ids.indexOf(old)))
      expect(Date.parse(item.createdAt)).toBeLessThan(week);

    // Someone who blocked Alice doesn't see her post trend, nor she Carol's reel once Carol blocks her.
    const blocked = await carol.client.from('blocks').insert({ blocked_id: alice.id });
    expect(blocked.error).toBeNull();
    expect(await trendingFor(carol.client)).not.toContain(photo);
    expect(await trendingFor(alice.client)).not.toContain(video);
  });

  it('leaves out what nobody else liked, and a private event’s posts for anyone not invited', async () => {
    const [erin, guest] = await Promise.all([createUser('erin'), createUser('guest')]);
    const unliked = await post(erin);
    // Liked by its author alone: a like, but not one that counts here.
    const own = await post(erin);
    await like([erin], { post: own });
    const { data: event, error } = await admin
      .from('events')
      .insert({
        host_id: erin.id,
        title: 'Garage night',
        starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        timezone: 'America/Chicago',
        venue_name: 'The shop',
        postal_code: '78701',
        is_private: true,
      })
      .select('id')
      .single();
    if (error) throw error;
    const inside = await post(erin, { event_id: event.id });
    const invited = await erin.client
      .from('event_invites')
      .insert({ event_id: event.id, user_id: guest.id });
    expect(invited.error).toBeNull();
    await like([guest], { post: inside });

    const hers = await trendingFor(erin.client);
    expect(hers).toContain(inside);
    expect(hers).not.toContain(own);
    expect(await trendingFor(guest.client)).toContain(inside);
    const outside = await trendingFor(bob.client);
    for (const left of [inside, unliked, own]) expect(outside).not.toContain(left);
  });

  // Last: it fills the row for whatever would come after it.
  it(`a week with ${TRENDING.max} liked posts fills the row by itself, one person’s too`, async () => {
    const [busy, liker] = await Promise.all([createUser('busy'), createUser('liker')]);
    const older = await post(liker);
    const aged = await admin
      .from('posts')
      .update({ created_at: new Date(Date.now() - 30 * 86_400_000).toISOString() })
      .eq('id', older);
    expect(aged.error).toBeNull();
    await like([busy, liker], { post: older });
    expect(await trendingFor(anon())).toContain(older);

    // A full row's worth from one person this week: written by the server, which the posting limit
    // leaves alone.
    const posted = await admin
      .from('posts')
      .insert(
        Array.from({ length: TRENDING.max }, () => ({ author_id: busy.id, photos: photos(busy) })),
      )
      .select('id');
    if (posted.error) throw posted.error;
    const liked = await admin
      .from('post_likes')
      .insert(posted.data.map(({ id }) => ({ post_id: id, user_id: liker.id })));
    expect(liked.error).toBeNull();

    const ids = await trendingFor(anon());
    expect(ids).toHaveLength(TRENDING.max);
    expect(ids).not.toContain(older);
    expect(ids.filter((id) => posted.data.some((p) => p.id === id)).length).toBeGreaterThan(1);
  });
});
