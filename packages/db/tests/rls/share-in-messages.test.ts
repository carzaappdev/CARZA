import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SharedKind } from '@carza/shared';
import { getConversation, getInbox, getPeopleToSendTo } from '../../src';
import { admin, anon, cleanup, createServiceShop, createUser, type TestUser } from './helpers';

// Sending a post, a reel or an event to people you follow (Mahdy, 2026-12-22): it arrives in Messages,
// and each side sees of it what they may see anywhere else.
let ann: TestUser;
let ben: TestUser;
let cal: TestUser;
/** Nobody here follows Dee. */
let dee: TestUser;
/** Wrote what is sent. */
let eve: TestUser;
let postId: string;
let reelId: string;
let eventId: string;

const follow = async (from: TestUser, to: TestUser) => {
  const { error } = await from.client.from('follows').insert({ followee_id: to.id });
  if (error) throw error;
};

const makePost = async (author: TestUser, fields: Record<string, unknown> = {}) => {
  const { data, error } = await admin
    .from('posts')
    .insert({ author_id: author.id, body: 'New wheels are on', ...fields })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
};

const makeEvent = async (host: TestUser, isPrivate = false) => {
  const { data, error } = await admin
    .from('events')
    .insert({
      host_id: host.id,
      title: 'Sunday cruise',
      starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      timezone: 'America/Chicago',
      venue_name: 'The lot',
      postal_code: '78701',
      is_private: isPrivate,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
};

const share = (from: TestUser, kind: SharedKind, id: string, to: TestUser[], note?: string) =>
  from.client.rpc('share_in_messages', {
    p_kind: kind,
    p_id: id,
    p_to: to.map((person) => person.id),
    p_note: note,
  });

/** The thread `viewer` has with `other`, as their screen loads it. */
async function thread(viewer: TestUser, other: TestUser) {
  const { data: id } = await viewer.client.rpc('start_direct_conversation', {
    p_user_id: other.id,
  });
  return (await getConversation(viewer.client, id!, viewer.id))!.messages;
}

beforeAll(async () => {
  [ann, ben, cal, dee, eve] = (await Promise.all(
    ['ann', 'ben', 'cal', 'dee', 'eve'].map((name) => createUser(`share-${name}`)),
  )) as [TestUser, TestUser, TestUser, TestUser, TestUser];
  await Promise.all([follow(ann, ben), follow(ann, cal)]);
  const files = `${eve.id}/${randomUUID()}`;
  const reel = await admin
    .from('reels')
    .insert({
      author_id: eve.id,
      video_path: `${files}.mp4`,
      poster_path: `${files}.webp`,
      width: 1080,
      height: 1920,
      duration_seconds: 12,
      caption: 'Cold start',
    })
    .select('id')
    .single();
  if (reel.error) throw reel.error;
  reelId = reel.data.id;
  [postId, eventId] = await Promise.all([makePost(eve), makeEvent(eve)]);
});
afterAll(cleanup);

describe('sending a post, a reel or an event', () => {
  it('reaches each person in their own thread with the sender, note and all', async () => {
    expect((await share(ann, 'post', postId, [ben, cal], '  look at this  ')).error).toBeNull();
    for (const friend of [ben, cal]) {
      const [inbox] = await getInbox(friend.client, friend.id);
      expect(inbox).toMatchObject({
        other: { id: ann.id },
        lastBody: 'look at this',
        lastShared: 'post',
        unread: true,
      });
      expect(await thread(friend, ann)).toMatchObject([
        {
          senderId: ann.id,
          body: 'look at this',
          shared: { kind: 'post', item: { id: postId, body: 'New wheels are on' } },
        },
      ]);
    }
    // Between the two of them, like every message.
    expect((await dee.client.from('messages').select('id').eq('shared_id', postId)).data).toEqual(
      [],
    );
  });

  it('needs no words: the inbox says what was sent', async () => {
    expect((await share(ann, 'reel', reelId, [ben])).error).toBeNull();
    expect((await share(ann, 'event', eventId, [ben])).error).toBeNull();
    expect((await thread(ben, ann)).slice(-2)).toMatchObject([
      { body: '', shared: { kind: 'reel', item: { id: reelId, body: 'Cold start' } } },
      { body: '', shared: { kind: 'event', item: { id: eventId, title: 'Sunday cruise' } } },
    ]);
    expect((await getInbox(ben.client, ben.id))[0]).toMatchObject({
      lastBody: '',
      lastShared: 'event',
    });
  });

  it('goes to people the sender follows, and to everyone picked or to nobody', async () => {
    const before = (await thread(ben, ann)).length;
    expect((await share(ann, 'post', postId, [ben, dee])).error?.code).toBe('42501');
    expect(await thread(ben, ann)).toHaveLength(before);
    // Being followed isn't following.
    expect((await share(ben, 'post', postId, [ann])).error?.code).toBe('42501');
    expect((await share(ann, 'post', postId, [ann])).error?.code).toBe('P0001');
    // Picked twice, sent once.
    expect((await share(ann, 'post', postId, [ben, ben])).error).toBeNull();
    expect(await thread(ben, ann)).toHaveLength(before + 1);
  });

  it('goes to 1 to 10 people at a time', async () => {
    const eleven = Array.from({ length: 11 }, () => ({ ...ben, id: randomUUID() }));
    expect((await share(ann, 'post', postId, eleven)).error?.code).toBe('22023');
    expect((await share(ann, 'post', postId, [])).error?.code).toBe('22023');
  });

  it('takes only what the sender can see', async () => {
    const [privateEvent, hidden] = await Promise.all([
      makeEvent(eve, true),
      createUser('share-fay'),
    ]);
    const [discussion, blocked] = await Promise.all([
      makePost(eve, { event_id: privateEvent }),
      makePost(hidden),
    ]);
    await hidden.client.from('blocks').insert({ blocked_id: ann.id });
    for (const [kind, id] of [
      ['event', privateEvent],
      ['post', discussion],
      ['post', blocked],
      ['post', reelId],
      ['reel', randomUUID()],
    ] as const)
      expect((await share(ann, kind, id, [ben])).error?.code, `${kind} ${id}`).toBe('P0002');
    const visitor = await anon().rpc('share_in_messages', {
      p_kind: 'post',
      p_id: postId,
      p_to: [ben.id],
    });
    expect(visitor.error?.code).toBe('42501');
  });

  it('shows the reader nothing they may not see, and nothing once it is gone', async () => {
    const privateEvent = await makeEvent(eve, true);
    const invite = { event_id: privateEvent, user_id: ann.id };
    expect((await eve.client.from('event_invites').insert(invite)).error).toBeNull();
    const discussion = await makePost(eve, { event_id: privateEvent });
    const deleted = await makePost(eve);
    for (const id of [discussion, deleted])
      expect((await share(ann, 'post', id, [cal])).error).toBeNull();
    await admin.from('posts').delete().eq('id', deleted);

    expect((await thread(cal, ann)).slice(-2).map((m) => m.shared)).toEqual([
      { kind: 'post', item: null },
      { kind: 'post', item: null },
    ]);
    // Ann is on the guest list, so she still sees the one that is there.
    expect((await thread(ann, cal)).slice(-2).map((m) => m.shared)).toMatchObject([
      { kind: 'post', item: { id: discussion } },
      { kind: 'post', item: null },
    ]);
  });

  it('is the table’s rule too, whoever writes to it', async () => {
    const write = async (from: TestUser, to: TestUser, fields: Record<string, unknown>) => {
      const { data: conversation_id } = await from.client.rpc('start_direct_conversation', {
        p_user_id: to.id,
      });
      const row = { conversation_id: conversation_id!, body: '', ...fields };
      return (await from.client.from('messages').insert(row)).error?.code;
    };
    const sent = { shared_kind: 'post', shared_id: postId };
    expect(await write(ben, ann, sent)).toBe('42501');
    expect(await write(ann, ben, { shared_kind: 'post' })).toBe('42501');
    expect(await write(ann, ben, {})).toBe('23514');
    // Ann isn't invited to this one.
    const uninvited = { shared_kind: 'event', shared_id: await makeEvent(eve, true) };
    expect(await write(ann, ben, uninvited)).toBe('42501');
    expect(await write(ann, ben, sent)).toBeUndefined();

    // A shop's team isn't someone you follow, even when you follow its owner.
    const owner = await createUser('share-shop');
    await follow(ann, owner);
    const { data: withShop } = await ann.client.rpc('start_service_conversation', {
      p_dealership_id: await createServiceShop(owner),
      p_body: 'Do you do alignments?',
    });
    const toShop = await ann.client
      .from('messages')
      .insert({ conversation_id: withShop!, body: 'like this', ...sent } as never);
    expect(toShop.error?.code).toBe('42501');
  });

  it('ends with a block: neither follows the other any more', async () => {
    const [gus, hal] = await Promise.all([createUser('share-gus'), createUser('share-hal')]);
    await follow(gus, hal);
    expect((await share(gus, 'post', postId, [hal])).error).toBeNull();
    await hal.client.from('blocks').insert({ blocked_id: gus.id });
    expect((await share(gus, 'post', postId, [hal])).error?.code).toBe('42501');
  });

  it('is kept with a report of the message, in the words the reporter saw', async () => {
    const report = async (reporter: TestUser, sharedId: string) => {
      const { data: message } = await reporter.client
        .from('messages')
        .select('id')
        .eq('shared_id', sharedId)
        .single();
      const { data } = await reporter.client
        .from('reports')
        .insert({ target_type: 'message', target_id: message!.id, reason: 'offensive' })
        .select('target_snapshot')
        .single();
      return data?.target_snapshot;
    };
    const mean = await makePost(eve, { body: 'Something mean' });
    expect((await share(ann, 'post', mean, [ben])).error).toBeNull();
    expect(await report(ben, mean)).toMatchObject({
      sender_id: ann.id,
      body: '',
      shared_kind: 'post',
      shared_id: mean,
      shared: { author_id: eve.id, words: 'Something mean' },
    });
    expect(await report(ben, reelId)).toMatchObject({ shared: { words: 'Cold start' } });
    expect(await report(ben, eventId)).toMatchObject({ shared: { words: 'Sunday cruise' } });

    // People can read their own reports, so one says no more than the message did.
    const privateEvent = await makeEvent(eve, true);
    const invite = { event_id: privateEvent, user_id: ann.id };
    expect((await eve.client.from('event_invites').insert(invite)).error).toBeNull();
    expect((await share(ann, 'event', privateEvent, [ben])).error).toBeNull();
    expect(await report(ben, privateEvent)).toMatchObject({
      shared_kind: 'event',
      shared_id: privateEvent,
      shared: null,
    });
  });
});

describe('who something can be sent to', () => {
  it('is the people you follow: the ones you message first, then the rest by name', async () => {
    const [ivy, zoe, abe, sue] = (await Promise.all(
      ['ivy', 'zoe', 'abe', 'sue'].map((name) => createUser(`share-${name}`)),
    )) as [TestUser, TestUser, TestUser, TestUser];
    const named = (user: TestUser, display_name: string) =>
      admin.from('profiles').update({ display_name }).eq('id', user.id);
    await Promise.all([named(zoe, 'Zoe'), named(abe, 'Abe'), named(sue, 'Sue')]);
    for (const friend of [zoe, abe, sue]) await follow(ivy, friend);
    expect((await share(ivy, 'post', postId, [sue])).error).toBeNull();
    // Dee writes to Ivy, but Ivy doesn't follow her.
    const { data: withDee } = await dee.client.rpc('start_direct_conversation', {
      p_user_id: ivy.id,
    });
    await dee.client.from('messages').insert({ conversation_id: withDee!, body: 'hi' });

    const people = await getPeopleToSendTo(ivy.client, ivy.id);
    expect(people.map((person) => person.display_name)).toEqual(['Sue', 'Abe', 'Zoe']);
    expect(await getPeopleToSendTo(dee.client, dee.id)).toEqual([]);
  });
});
