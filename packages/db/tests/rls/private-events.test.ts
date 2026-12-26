import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// Private, invite-only events (the owner, 2026-12-20): seen by the host, the guests and Carza's admins only.
let host: TestUser;
let guest: TestUser;
let other: TestUser;
let outsider: TestUser;
let carza: TestUser;

beforeAll(async () => {
  [host, guest, other, outsider] = await Promise.all([
    createUser('host'),
    createUser('guest'),
    createUser('other'),
    createUser('outsider'),
  ]);
  carza = await createCarzaAdmin();
});
afterAll(cleanup);

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

// Made by the server (hosts may make 5 events a day), as the host's.
async function createEvent(isPrivate = true) {
  const { data, error } = await admin
    .from('events')
    .insert({
      host_id: host.id,
      title: 'Garage night',
      starts_at: inDays(2),
      timezone: 'America/Chicago',
      venue_name: 'The shop',
      postal_code: '78701',
      is_private: isPrivate,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

async function invite(by: TestUser, eventId: string, user: TestUser) {
  return by.client.from('event_invites').insert({ event_id: eventId, user_id: user.id });
}

async function usernameOf(user: TestUser) {
  const { data } = await admin.from('profiles').select('username').eq('id', user.id).single();
  return data!.username!;
}

async function sees(user: TestUser | null, eventId: string) {
  const client = user ? user.client : anon();
  const { data } = await client.from('events').select('id').eq('id', eventId);
  return (data ?? []).length === 1;
}

describe('private events', () => {
  it('are seen by the host, the guests and Carza; anyone else gets only the host, for the locked page', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();

    expect(await sees(host, id)).toBe(true);
    expect(await sees(guest, id)).toBe(true);
    expect(await sees(carza, id)).toBe(true);
    expect(await sees(outsider, id)).toBe(false);
    expect(await sees(null, id)).toBe(false);

    // Who's going is the event's too.
    const going = (client: ReturnType<typeof anon>) =>
      client.from('event_rsvps').select('user_id').eq('event_id', id);
    expect((await going(guest.client)).data).toEqual([{ user_id: host.id }]);
    expect((await going(outsider.client)).data).toEqual([]);
    expect((await going(anon())).data).toEqual([]);

    const name = await usernameOf(host);
    const locked = (client: ReturnType<typeof anon>) =>
      client.rpc('private_event_host', { p_event_id: id });
    expect((await locked(outsider.client)).data).toEqual([
      expect.objectContaining({ username: name }),
    ]);
    expect((await locked(anon())).data).toEqual([expect.objectContaining({ username: name })]);
    // Someone who may see it gets the event itself, not the locked page.
    expect((await locked(guest.client)).data).toEqual([]);
  });

  it('let only the host and the guests go, and tell each guest they were invited', async () => {
    const id = await createEvent();
    const notGoing = await outsider.client.from('event_rsvps').insert({ event_id: id });
    expect(notGoing.error?.message).toMatch(/invite only/);

    expect((await invite(host, id, guest)).error).toBeNull();
    expect((await guest.client.from('event_rsvps').insert({ event_id: id })).error).toBeNull();

    const { data: told } = await guest.client
      .from('notifications')
      .select('type, data')
      .eq('type', 'event_invite')
      .eq('data->>event_id', id);
    expect(told).toEqual([
      {
        type: 'event_invite',
        data: expect.objectContaining({ actor_id: host.id, snippet: 'Garage night' }),
      },
    ]);
  });

  it('have a guest list only the host and up to 3 admins run', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();
    // A guest doesn't invite, or make themselves an admin.
    expect((await invite(guest, id, other)).error).not.toBeNull();
    await guest.client
      .from('event_invites')
      .update({ is_admin: true })
      .eq('event_id', id)
      .eq('user_id', guest.id);
    const { data: mine } = await admin
      .from('event_invites')
      .select('is_admin')
      .eq('event_id', id)
      .eq('user_id', guest.id)
      .single();
    expect(mine?.is_admin).toBe(false);

    // The host makes them an admin: now they invite, and see the list.
    expect(
      (
        await host.client
          .from('event_invites')
          .update({ is_admin: true })
          .eq('event_id', id)
          .eq('user_id', guest.id)
      ).error,
    ).toBeNull();
    expect((await invite(guest, id, other)).error).toBeNull();
    expect(await sees(other, id)).toBe(true);
    const { data: list } = await guest.client
      .from('event_invites')
      .select('user_id')
      .eq('event_id', id);
    expect(list?.map((r) => r.user_id).sort()).toEqual([guest.id, other.id].sort());
    // A plain guest sees only their own invite.
    const { data: own } = await other.client
      .from('event_invites')
      .select('user_id')
      .eq('event_id', id);
    expect(own).toEqual([{ user_id: other.id }]);

    // An admin removes a guest, but not another admin.
    const more = await Promise.all(['a2', 'a3', 'a4'].map((label) => createUser(label)));
    for (const user of more) expect((await invite(host, id, user)).error).toBeNull();
    for (const user of more.slice(0, 2)) {
      const { error } = await host.client
        .from('event_invites')
        .update({ is_admin: true })
        .eq('event_id', id)
        .eq('user_id', user.id);
      expect(error).toBeNull();
    }
    // A fourth admin is one too many.
    const fourth = await host.client
      .from('event_invites')
      .update({ is_admin: true })
      .eq('event_id', id)
      .eq('user_id', more[2]!.id);
    expect(fourth.error?.message).toMatch(/3 admins at most/);
    await guest.client.from('event_invites').delete().eq('event_id', id).eq('user_id', more[0]!.id);
    expect(await sees(more[0]!, id)).toBe(true);
    await guest.client.from('event_invites').delete().eq('event_id', id).eq('user_id', other.id);
    expect(await sees(other, id)).toBe(false);
  });

  it('take a guest who leaves or is removed off the event, RSVP and invitation included', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();
    expect((await guest.client.from('event_rsvps').insert({ event_id: id })).error).toBeNull();

    expect(
      (await guest.client.from('event_invites').delete().eq('event_id', id).eq('user_id', guest.id))
        .error,
    ).toBeNull();
    expect(await sees(guest, id)).toBe(false);
    const { data: rsvps } = await admin.from('event_rsvps').select('user_id').eq('event_id', id);
    expect(rsvps).toEqual([{ user_id: host.id }]);
    const { data: told } = await admin
      .from('notifications')
      .select('id')
      .eq('user_id', guest.id)
      .eq('type', 'event_invite')
      .eq('data->>event_id', id);
    expect(told).toEqual([]);
  });

  it('can be joined with the private link while it is on, and only with the right one', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();
    // A plain guest can't turn the link on.
    expect(
      (await guest.client.rpc('set_event_invite_link', { p_event_id: id, p_on: true })).error,
    ).not.toBeNull();

    const { data: token, error } = await host.client.rpc('set_event_invite_link', {
      p_event_id: id,
      p_on: true,
    });
    expect(error).toBeNull();
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    // Only the host and admins read it back.
    expect(
      (await guest.client.from('event_invite_links').select('token').eq('event_id', id)).data,
    ).toEqual([]);
    expect(
      (await host.client.from('event_invite_links').select('token').eq('event_id', id)).data,
    ).toEqual([{ token }]);

    // A link that doesn't work is a plain no (so the try still counts toward the limit).
    const wrong = await outsider.client.rpc('join_event_by_link', {
      p_event_id: id,
      p_token: 'x'.repeat(24),
    });
    expect(wrong).toMatchObject({ data: false, error: null });
    expect(await sees(outsider, id)).toBe(false);
    expect(
      (await outsider.client.rpc('join_event_by_link', { p_event_id: id, p_token: token! })).data,
    ).toBe(true);
    expect(await sees(outsider, id)).toBe(true);
    // Joining by link tells nobody.
    const { data: told } = await outsider.client
      .from('notifications')
      .select('id')
      .eq('type', 'event_invite');
    expect(told).toEqual([]);

    // Off and on again is a new link: the old one stops working.
    await host.client.rpc('set_event_invite_link', { p_event_id: id, p_on: false });
    const { data: fresh } = await host.client.rpc('set_event_invite_link', {
      p_event_id: id,
      p_on: true,
    });
    expect(fresh).not.toBe(token);
    const stale = await other.client.rpc('join_event_by_link', { p_event_id: id, p_token: token! });
    expect(stale.data).toBe(false);
    expect(await sees(other, id)).toBe(false);
  });

  it('don’t let someone the host took off come back by the private link, until they’re invited again', async () => {
    const id = await createEvent();
    const { data: token } = await host.client.rpc('set_event_invite_link', {
      p_event_id: id,
      p_on: true,
    });
    const join = (user: TestUser) =>
      user.client.rpc('join_event_by_link', { p_event_id: id, p_token: token! });
    expect((await join(outsider)).data).toBe(true);

    await host.client.from('event_invites').delete().eq('event_id', id).eq('user_id', outsider.id);
    expect(await sees(outsider, id)).toBe(false);
    expect((await join(outsider)).error?.message).toMatch(/taken off this event’s guest list/);
    expect(await sees(outsider, id)).toBe(false);

    // Invited again, they're back, and the link works for them again.
    expect((await invite(host, id, outsider)).error).toBeNull();
    await outsider.client
      .from('event_invites')
      .delete()
      .eq('event_id', id)
      .eq('user_id', outsider.id);
    // Leaving on their own isn't being taken off.
    expect((await join(outsider)).data).toBe(true);
    expect(await sees(outsider, id)).toBe(true);
  });

  it('keep their discussion to the guests, replies, mentions and For You included', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();
    const outsiderName = await usernameOf(outsider);
    const guestName = await usernameOf(guest);

    const { data: post, error } = await host.client
      .from('posts')
      .insert({ body: `Bring snacks @${outsiderName} @${guestName}`, event_id: id })
      .select('id')
      .single();
    expect(error).toBeNull();
    const { data: reply } = await guest.client
      .from('posts')
      .insert({ body: 'On it', reply_to_id: post!.id })
      .select('id')
      .single();
    expect(reply).not.toBeNull();

    const read = (client: ReturnType<typeof anon>, postId: string) =>
      client.from('posts').select('id').eq('id', postId);
    expect((await read(guest.client, post!.id)).data).toHaveLength(1);
    expect((await read(outsider.client, post!.id)).data).toEqual([]);
    expect((await read(outsider.client, reply!.id)).data).toEqual([]);
    expect((await read(anon(), reply!.id)).data).toEqual([]);

    // Nobody outside posts into it, or replies in its thread.
    const intoEvent = await outsider.client.from('posts').insert({ body: 'Hi', event_id: id });
    expect(intoEvent.error?.message).toMatch(/invite only/);
    const intoThread = await outsider.client
      .from('posts')
      .insert({ body: 'Hi', reply_to_id: reply!.id });
    expect(intoThread.error?.message).toMatch(/invite only/);

    // Only the guest mentioned is told.
    const mentioned = async (user: TestUser) =>
      (
        await user.client
          .from('notifications')
          .select('id')
          .eq('type', 'mention')
          .eq('data->>post_id', post!.id)
      ).data;
    expect(await mentioned(guest)).toHaveLength(1);
    expect(await mentioned(outsider)).toEqual([]);

    for (const feed of ['for_you_feed', 'for_you_items'] as const) {
      const seen = async (client: ReturnType<typeof anon>) =>
        ((await client.rpc(feed, { p_limit: 50 })).data ?? []).map((p) => p.id);
      expect(await seen(guest.client), feed).toContain(post!.id);
      expect(await seen(outsider.client), feed).not.toContain(post!.id);
      expect(await seen(anon()), feed).not.toContain(post!.id);
    }

    // However deep the thread goes, its replies stay the event's.
    let parent = reply!.id;
    for (let depth = 0; depth < 3; depth++) {
      const { data: deeper, error: deeperError } = await host.client
        .from('posts')
        .insert({ body: `Reply ${depth}`, reply_to_id: parent })
        .select('id')
        .single();
      expect(deeperError).toBeNull();
      parent = deeper!.id;
    }
    expect((await read(guest.client, parent)).data).toHaveLength(1);
    expect((await read(outsider.client, parent)).data).toEqual([]);
    expect((await read(anon(), parent)).data).toEqual([]);

    // Likes go with their post: unseen, and unlikeable, from outside.
    expect((await guest.client.from('post_likes').insert({ post_id: post!.id })).error).toBeNull();
    expect(
      (await outsider.client.from('post_likes').insert({ post_id: post!.id })).error,
    ).not.toBeNull();
    const likes = (client: ReturnType<typeof anon>) =>
      client.from('post_likes').select('user_id').eq('post_id', post!.id);
    expect((await likes(guest.client)).data).toEqual([{ user_id: guest.id }]);
    expect((await likes(outsider.client)).data).toEqual([]);
    expect((await likes(anon())).data).toEqual([]);

    // Carza's admins read the discussion; they don't take part, or RSVP.
    expect((await read(carza.client, parent)).data).toHaveLength(1);
    const byCarza = await carza.client.from('posts').insert({ body: 'Hi', event_id: id });
    expect(byCarza.error?.message).toMatch(/invite only/);
    expect(
      (await carza.client.from('event_rsvps').insert({ event_id: id })).error?.message,
    ).toMatch(/invite only/);

    // A guest taken off the list still sees, and can delete, what they wrote.
    await host.client.from('event_invites').delete().eq('event_id', id).eq('user_id', guest.id);
    expect((await read(guest.client, reply!.id)).data).toHaveLength(1);
    expect((await read(guest.client, post!.id)).data).toEqual([]);
    const { data: deleted } = await guest.client
      .from('posts')
      .delete()
      .eq('id', reply!.id)
      .select('id');
    expect(deleted).toHaveLength(1);
  });

  it('keep the people going when an event turns private, and lose the link when it turns public', async () => {
    const id = await createEvent(false);
    expect((await outsider.client.from('event_rsvps').insert({ event_id: id })).error).toBeNull();
    // Going, then blocked the host: they don't come along onto the guest list.
    expect((await other.client.from('event_rsvps').insert({ event_id: id })).error).toBeNull();
    expect((await other.client.from('blocks').insert({ blocked_id: host.id })).error).toBeNull();
    // A public event has no guest list.
    expect((await invite(host, id, guest)).error).not.toBeNull();

    expect(
      (await host.client.from('events').update({ is_private: true }).eq('id', id)).error,
    ).toBeNull();
    expect(await sees(outsider, id)).toBe(true);
    expect(await sees(guest, id)).toBe(false);
    const { data: listed } = await admin.from('event_invites').select('user_id').eq('event_id', id);
    expect(listed).toEqual([{ user_id: outsider.id }]);
    await other.client.from('blocks').delete().eq('blocked_id', host.id);
    // Already going: nobody is told they were invited.
    const { data: told } = await outsider.client
      .from('notifications')
      .select('id')
      .eq('type', 'event_invite');
    expect(told).toEqual([]);

    await host.client.rpc('set_event_invite_link', { p_event_id: id, p_on: true });
    expect(
      (await host.client.from('events').update({ is_private: false }).eq('id', id)).error,
    ).toBeNull();
    const { data: link } = await admin
      .from('event_invite_links')
      .select('token')
      .eq('event_id', id);
    expect(link).toEqual([]);
    expect(await sees(guest, id)).toBe(true);
  });

  it('take people off each other’s guest lists when one blocks the other', async () => {
    const id = await createEvent();
    expect((await invite(host, id, guest)).error).toBeNull();
    expect((await host.client.from('blocks').insert({ blocked_id: guest.id })).error).toBeNull();
    expect(await sees(guest, id)).toBe(false);
    expect((await invite(host, id, guest)).error).not.toBeNull();
    await host.client.from('blocks').delete().eq('blocked_id', guest.id);
  });

  it('can’t list the host as a guest, or let anyone outside the list read it', async () => {
    const id = await createEvent();
    expect(
      (await host.client.from('event_invites').insert({ event_id: id, user_id: host.id })).error,
    ).not.toBeNull();
    expect((await invite(host, id, guest)).error).toBeNull();
    // Someone outside the list learns nothing about the event from a refusal.
    expect((await invite(outsider, id, host)).error?.message).toMatch(/Only the host/);
    expect(
      (await outsider.client.from('event_invites').select('user_id').eq('event_id', id)).data,
    ).toEqual([]);
    expect(
      (await anon().from('event_invites').select('user_id').eq('event_id', id)).error,
    ).not.toBeNull();
  });
});
