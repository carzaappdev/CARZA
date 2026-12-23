import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { TypedClient } from '../../src';
import type { Database } from '../../src/database.types';
import {
  addMember,
  admin,
  anon,
  catalogIds,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// Suspending a member (Mahdy, 2026-12-23): signed out, refused at sign-in, and hidden with everything
// they made from everyone but Carza's admins, until one of them lifts it. The tests follow one member
// from before the suspension to after it, in order.

let carza: TestUser;
let friend: TestUser;
let member: TestUser;
let dealershipId: string;
let conversationId: string;
/** The token the member had when they were suspended: the API takes one until it runs out. */
let stale: TypedClient;
/** One of everything a member makes, each as a way to look for it. */
let made: Record<string, (as: TypedClient) => PromiseLike<{ data: unknown[] | null }>>;
/** What was reported, by the kind of thing. */
let reported: Record<'user' | 'message' | 'post', string>;
const password = `pw-${randomUUID()}`;

const suspend = (
  who: { id: string },
  reason = 'Selling cars that aren’t theirs',
  as = carza.client,
) => as.rpc('suspend_member', { p_user_id: who.id, p_reason: reason });
const lift = (who: { id: string }, as = carza.client) =>
  as.rpc('lift_suspension', { p_user_id: who.id });
const signIn = () => anon().auth.signInWithPassword({ email: member.email, password });

/** Which of the member's things this viewer gets. */
async function seenBy(as: TypedClient) {
  const found = await Promise.all(
    Object.entries(made).map(async ([what, look]) => ((await look(as)).data?.length ? [what] : [])),
  );
  return found.flat();
}

const idOf = async (row: PromiseLike<{ data: { id: string } | null; error: unknown }>) => {
  const { data, error } = await row;
  if (error || !data) throw error ?? new Error('nothing was made');
  return data.id;
};

beforeAll(async () => {
  let owner: TestUser;
  [carza, owner, friend, member] = await Promise.all([
    createCarzaAdmin('sus-carza'),
    createUser('sus-owner'),
    createUser('sus-friend'),
    createUser('sus-member'),
  ]);
  await admin.auth.admin.updateUserById(member.id, { password });
  dealershipId = await createDealership(owner);
  await addMember(dealershipId, member, 'staff');

  const { makeId, modelId } = await catalogIds();
  const { listingId, vehicleId } = await createListing(member);
  const as = member.client;
  const event = (isPrivate: boolean) =>
    idOf(
      as
        .from('events')
        .insert({
          title: 'Night drive',
          starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          timezone: 'America/Chicago',
          venue_name: 'The shop',
          postal_code: '78701',
          is_private: isPrivate,
        })
        .select('id')
        .single(),
    );
  const post = await idOf(as.from('posts').insert({ body: 'Priced to go' }).select('id').single());
  const reel = await idOf(
    as
      .from('reels')
      .insert({
        video_path: `${member.id}/${randomUUID()}.mp4`,
        poster_path: `${member.id}/${randomUUID()}.webp`,
        width: 1080,
        height: 1920,
        duration_seconds: 10,
        caption: 'Launch',
      })
      .select('id')
      .single(),
  );
  const openEvent = await event(false);
  const privateEvent = await event(true);
  const garageCar = await idOf(
    as
      .from('garage_cars')
      .insert({ year: 2019, make_id: makeId, model_id: modelId })
      .select('id')
      .single(),
  );
  const { data: part } = await admin.from('parts').select('id').limit(1).single();
  const review = await idOf(
    as.from('part_reviews').insert({ part_id: part!.id, rating: 5 }).select('id').single(),
  );
  const byId =
    (table: 'profiles' | 'posts' | 'reels' | 'events' | 'listings', id: string) =>
    (c: TypedClient) =>
      c.from(table).select('id').eq('id', id);
  made = {
    profile: byId('profiles', member.id),
    post: byId('posts', post),
    reel: byId('reels', reel),
    event: byId('events', openEvent),
    'private event': byId('events', privateEvent),
    'garage car': (c) => c.from('garage_cars').select('id').eq('id', garageCar),
    'part review': (c) => c.from('part_reviews').select('id').eq('id', review),
    'car for sale': byId('listings', listingId),
    'its details': (c) => c.from('vehicles').select('id').eq('id', vehicleId),
    'its photo': (c) => c.from('listing_photos').select('id').eq('listing_id', listingId),
  };

  // The friend is a guest, is followed, has a conversation with the member, and has reported them.
  const { data: thread } = await friend.client.rpc('start_direct_conversation', {
    p_user_id: member.id,
  });
  conversationId = thread!;
  const message = await idOf(
    as
      .from('messages')
      .insert({ conversation_id: conversationId, body: 'Send a deposit' })
      .select('id')
      .single(),
  );
  const { error } = await as
    .from('event_invites')
    .insert({ event_id: privateEvent, user_id: friend.id });
  if (error) throw error;
  await as.from('follows').insert({ followee_id: friend.id });
  reported = { user: member.id, message, post };
  for (const kind of ['user', 'message', 'post'] as const) {
    const { error: refused } = await friend.client
      .from('reports')
      .insert({ target_type: kind, target_id: reported[kind], reason: 'scam' });
    if (refused) throw refused;
  }
  // Fast enough for the game's Top 10.
  await admin
    .from('game_scores')
    .insert({ user_id: member.id, best_score: 2000, best_at: new Date().toISOString() });

  const { data } = await member.client.auth.getSession();
  stale = createClient<Database>(inject('supabaseUrl'), inject('publishableKey'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${data.session!.access_token}` } },
  });
});
afterAll(cleanup);

const alertsAboutThem = async () =>
  (await friend.client.from('notifications').select('type').eq('data->>actor_id', member.id)).data;
const conversations = async (as: TypedClient) =>
  ((await as.rpc('direct_inbox', { p_limit: 50 })).data ?? []).length;
const onTheBoard = async (as: TypedClient) =>
  ((await as.rpc('game_leaderboard')).data ?? []).filter((row) => row.score === 2000).length;

describe('suspending a member', () => {
  it('is for Carza’s admins only, says why, and is never done to Carza’s own accounts', async () => {
    for (const as of [friend.client, member.client, anon()]) {
      expect((await suspend(member, 'x', as)).error?.code).toBe('42501');
      expect((await lift(member, as)).error?.code).toBe('42501');
    }
    expect((await suspend(member, '  ')).error?.code).toBe('23514');
    expect((await suspend({ id: randomUUID() })).error?.code).toBe('P0002');
    expect((await suspend(carza)).error?.code).toBe('P0001');
    const official = await createUser('sus-official');
    await admin.from('profiles').update({ official: true }).eq('id', official.id);
    expect((await suspend(official)).error?.code).toBe('P0001');
    // Only through the two functions, for Carza too.
    const written = await carza.client
      .from('suspensions')
      .insert({ user_id: friend.id, reason: 'x' });
    expect(written.error?.code).toBe('42501');
  });

  it('hides them and what they made from everyone but Carza', async () => {
    const everything = Object.keys(made);
    expect(await seenBy(friend.client)).toEqual(everything);
    expect(await seenBy(anon())).toEqual(everything.filter((what) => what !== 'private event'));
    expect(await alertsAboutThem()).not.toEqual([]);
    expect(await conversations(friend.client)).toBe(1);
    expect(await onTheBoard(anon())).toBe(1);

    expect((await suspend(member)).error).toBeNull();

    expect(await seenBy(friend.client)).toEqual([]);
    expect(await seenBy(anon())).toEqual([]);
    expect(await seenBy(carza.client)).toEqual(everything);
    expect(await alertsAboutThem()).toEqual([]);
    expect(await conversations(friend.client)).toBe(0);
    expect(await onTheBoard(anon())).toBe(0);

    // Nor can anyone reach them.
    for (const { error } of [
      await friend.client.from('follows').insert({ followee_id: member.id }),
      await friend.client
        .from('messages')
        .insert({ conversation_id: conversationId, body: 'Where is my car?' }),
      await friend.client.rpc('start_direct_conversation', { p_user_id: member.id }),
    ])
      expect(error?.code).toBe('42501');
  });

  it('signs them out, and refuses them at sign-in', async () => {
    expect((await signIn()).error?.code).toBe('user_banned');
    expect((await member.client.auth.refreshSession()).error).not.toBeNull();
    expect((await stale.auth.getUser()).error).not.toBeNull();
  });

  it('leaves the token they had with nothing to do', async () => {
    const attempts = [
      stale.from('posts').insert({ body: 'Still here' }),
      stale.from('messages').insert({ conversation_id: conversationId, body: 'Still here' }),
      stale.from('reports').insert({ target_type: 'user', target_id: friend.id, reason: 'spam' }),
    ];
    for (const { error } of await Promise.all(attempts)) expect(error?.code).toBe('42501');
    // The business they work at goes on without them: all they still get is that they work there.
    const team = (as: TypedClient) =>
      as.from('dealership_members').select('user_id').eq('dealership_id', dealershipId);
    expect((await team(stale)).data).toEqual([{ user_id: member.id }]);
    expect((await team(carza.client)).data).toHaveLength(2);
  });

  it('answers the reports on them and their messages, not the ones on what they posted', async () => {
    const { data } = await carza.client
      .from('reports')
      .select('target_type, status, resolved_by')
      .in('target_id', Object.values(reported))
      .order('target_type');
    expect(data).toHaveLength(3);
    expect(data).toEqual(
      expect.arrayContaining([
        { target_type: 'user', status: 'resolved', resolved_by: carza.id },
        { target_type: 'message', status: 'resolved', resolved_by: carza.id },
        { target_type: 'post', status: 'open', resolved_by: null },
      ]),
    );
  });

  it('is lifted by Carza, which brings everything back and keeps the record', async () => {
    // Suspended already: the reason given first stays.
    expect((await suspend(member, 'Another reason')).error).toBeNull();
    expect((await lift(member)).error).toBeNull();
    expect((await lift(member)).error?.code).toBe('P0002');

    expect(await seenBy(friend.client)).toEqual(Object.keys(made));
    expect(await conversations(friend.client)).toBe(1);
    expect((await signIn()).error).toBeNull();

    const record = (as: TypedClient) =>
      as
        .from('suspensions')
        .select('reason, suspended_by, lifted_by, lifted_at')
        .eq('user_id', member.id);
    expect((await record(carza.client)).data).toEqual([
      {
        reason: 'Selling cars that aren’t theirs',
        suspended_by: carza.id,
        lifted_by: carza.id,
        lifted_at: expect.any(String),
      },
    ]);
    // Nobody but Carza ever reads it, the member included.
    expect((await record(friend.client)).data).toEqual([]);
    expect((await record(stale)).data).toEqual([]);
    expect((await record(anon())).error?.code).toBe('42501');
  });
});
