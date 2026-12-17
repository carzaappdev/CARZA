import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// Cruise Radar: the host sets a route and goes live; members going share their latest position, and only
// members going to that cruise see it, while it is live and never across a block.

// Each host makes 5 events a day at most, so the sharing tests have a host of their own.
let host: TestUser;
let host2: TestUser;
let host3: TestUser;
let rider: TestUser;
let other: TestUser;
let outsider: TestUser;

beforeAll(async () => {
  [host, host2, host3, rider, other, outsider] = await Promise.all([
    createUser('cruise-host'),
    createUser('cruise-host2'),
    createUser('cruise-host3'),
    createUser('cruise-rider'),
    createUser('cruise-other'),
    createUser('cruise-outsider'),
  ]);
});
afterAll(cleanup);

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

const route = {
  stops: [
    { lat: 30.2616, lng: -97.7451 },
    { lat: 30.3216, lng: -97.7731 },
  ],
  line: [
    [-97.7451, 30.2616],
    [-97.7731, 30.3216],
  ],
  distanceM: 7500,
  durationS: 900,
};

async function createCruise(startsInHours = 1, withRoute = true, by = host) {
  // A new event carries its route in the same insert.
  const { data, error } = await by.client
    .from('events')
    .insert({
      title: 'Night cruise',
      starts_at: inHours(startsInHours),
      ends_at: inHours(startsInHours + 3),
      timezone: 'America/Chicago',
      venue_name: 'The bridge',
      postal_code: '78701',
      cruise_route: withRoute ? route : null,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

async function going(user: TestUser, eventId: string) {
  const { error } = await user.client.from('event_rsvps').insert({ event_id: eventId });
  if (error) throw error;
}

const share = (user: TestUser, eventId: string, lat = 30.27, lng = -97.75) =>
  user.client.rpc('share_cruise_position', { p_event_id: eventId, p_lat: lat, p_lng: lng });

const seen = async (user: TestUser, eventId: string) =>
  (
    (await user.client.from('cruise_positions').select('user_id').eq('event_id', eventId)).data ??
    []
  )
    .map((r) => r.user_id)
    .sort();

describe('cruise route', () => {
  it('is set only by the host, in its own shape, and null makes the event an ordinary one again', async () => {
    const id = await createCruise(1, false);
    await going(rider, id);
    expect(
      (await rider.client.rpc('set_cruise_route', { p_event_id: id, p_route: route })).error?.code,
    ).toBe('42501');
    const oneStop = { ...route, stops: route.stops.slice(0, 1) };
    expect(
      (await host.client.rpc('set_cruise_route', { p_event_id: id, p_route: oneStop })).error?.code,
    ).toBe('23514');
    expect(
      (await host.client.rpc('set_cruise_route', { p_event_id: id, p_route: route })).error,
    ).toBeNull();
    // Nobody writes the cruise columns directly, the host included.
    await host.client
      .from('events')
      .update({ cruise_started_at: inHours(0) })
      .eq('id', id);
    const read = await anon()
      .from('events')
      .select('cruise_route, cruise_started_at')
      .eq('id', id)
      .single();
    expect(read.data?.cruise_route).toEqual(route);
    expect(read.data?.cruise_started_at).toBeNull();

    expect(
      (await host.client.rpc('set_cruise_route', { p_event_id: id, p_route: null })).error,
    ).toBeNull();
    const cleared = await anon().from('events').select('cruise_route').eq('id', id).single();
    expect(cleared.data?.cruise_route).toBeNull();
  });
});

describe('going live', () => {
  it('is the host’s, from 2 hours before the start, on an event with a route', async () => {
    const later = await createCruise(3);
    expect((await host.client.rpc('start_cruise', { p_event_id: later })).error?.code).toBe(
      '55000',
    );
    const noRoute = await createCruise(1, false);
    expect((await host.client.rpc('start_cruise', { p_event_id: noRoute })).error?.code).toBe(
      '22023',
    );
    const id = await createCruise(1);
    await going(rider, id);
    expect((await rider.client.rpc('start_cruise', { p_event_id: id })).error?.code).toBe('42501');
    expect((await host.client.rpc('start_cruise', { p_event_id: id })).error).toBeNull();
    expect((await rider.client.rpc('end_cruise', { p_event_id: id })).error?.code).toBe('42501');
  });
});

describe('sharing a position', () => {
  it('needs the member going and the cruise live', async () => {
    const id = await createCruise(1, true, host2);
    expect((await share(outsider, id)).error?.code).toBe('42501');
    await going(rider, id);
    expect((await share(rider, id)).error?.code).toBe('55000');
    expect(
      (await anon().rpc('share_cruise_position', { p_event_id: id, p_lat: 1, p_lng: 1 })).error,
    ).not.toBeNull();
    await host2.client.rpc('start_cruise', { p_event_id: id });
    expect((await share(rider, id)).error).toBeNull();
    // Out of range is refused, and nobody writes the table directly.
    expect((await share(rider, id, 91, 0)).error?.code).toBe('23514');
    const direct = await rider.client
      .from('cruise_positions')
      .insert({ event_id: id, user_id: rider.id, lat: 1, lng: 1 });
    expect(direct.error).not.toBeNull();
  });

  it('is seen by members going while live, never by others or across a block', async () => {
    const id = await createCruise(1, true, host2);
    await Promise.all([going(rider, id), going(other, id)]);
    await host2.client.rpc('start_cruise', { p_event_id: id });
    await Promise.all([share(rider, id), share(other, id)]);

    expect(await seen(host2, id)).toEqual([rider.id, other.id].sort());
    expect(await seen(rider, id)).toEqual([rider.id, other.id].sort());
    expect(await seen(outsider, id)).toEqual([]);
    expect(
      (await anon().from('cruise_positions').select('user_id').eq('event_id', id)).data ?? [],
    ).toEqual([]);

    // A block hides the two of them from each other; each still sees their own position.
    await other.client.from('blocks').insert({ blocked_id: rider.id });
    expect(await seen(other, id)).toEqual([other.id]);
    expect(await seen(rider, id)).toEqual([rider.id]);
    expect(await seen(host2, id)).toEqual([rider.id, other.id].sort());
    await other.client.from('blocks').delete().eq('blocked_id', rider.id);
  });

  it('stops when the member turns it off, leaves Going, or the cruise ends or is cancelled', async () => {
    const id = await createCruise(1, true, host2);
    await Promise.all([going(rider, id), going(other, id)]);
    await host2.client.rpc('start_cruise', { p_event_id: id });
    await Promise.all([share(rider, id), share(other, id)]);

    // Only their own: deleting someone else's position does nothing.
    await rider.client.from('cruise_positions').delete().eq('event_id', id).eq('user_id', other.id);
    expect(await seen(host2, id)).toEqual([rider.id, other.id].sort());
    await rider.client.from('cruise_positions').delete().eq('event_id', id).eq('user_id', rider.id);
    expect(await seen(host2, id)).toEqual([other.id]);

    await other.client.from('event_rsvps').delete().eq('event_id', id).eq('user_id', other.id);
    expect(await seen(host2, id)).toEqual([]);

    await going(other, id);
    await Promise.all([share(rider, id), share(other, id)]);
    expect(await seen(rider, id)).toHaveLength(2);
    expect((await host2.client.rpc('end_cruise', { p_event_id: id })).error).toBeNull();
    expect(await seen(rider, id)).toEqual([]);
    expect((await share(rider, id)).error?.code).toBe('55000');

    // Live again, then cancelled.
    expect((await host2.client.rpc('start_cruise', { p_event_id: id })).error).toBeNull();
    expect((await share(rider, id)).error).toBeNull();
    await host2.client
      .from('events')
      .update({ cancelled_at: inHours(0) })
      .eq('id', id);
    expect(await seen(rider, id)).toEqual([]);
    expect((await share(rider, id)).error?.code).toBe('55000');
  });
});

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const kept = async (eventId: string) =>
  ((await admin.from('cruise_positions').select('user_id').eq('event_id', eventId)).data ?? [])
    .map((r) => r.user_id)
    .sort();

describe('what the database holds', () => {
  it('checks every value of a route, and only the route goes in with an event', async () => {
    const event = {
      title: 'Bad route',
      starts_at: inHours(1),
      timezone: 'America/Chicago',
      venue_name: 'Lot',
      postal_code: '78701',
    };
    for (const bad of [
      {
        ...route,
        stops: [
          { lat: 'north', lng: 1 },
          { lat: 30.3, lng: -97.7 },
        ],
      },
      { ...route, note: 'anything else' },
      {
        ...route,
        line: [
          [200, 1],
          [1, 1],
        ],
      },
      { ...route, distanceM: -1 },
    ]) {
      const { error } = await host3.client.from('events').insert({ ...event, cruise_route: bad });
      expect(error?.code).toBe('23514');
    }
    const live = await host3.client
      .from('events')
      .insert({ ...event, cruise_started_at: inHours(0) });
    expect(live.error?.code).toBe('42501');
  });

  it('shows nobody else a position 10 minutes old, one whose member left, or one past 12 hours', async () => {
    const id = await createCruise(1, true, host3);
    await Promise.all([going(rider, id), going(other, id)]);
    await host3.client.rpc('start_cruise', { p_event_id: id });
    await Promise.all([share(rider, id), share(other, id)]);
    expect(await seen(other, id)).toEqual([rider.id, other.id].sort());

    await admin
      .from('cruise_positions')
      .update({ updated_at: minutesAgo(11) })
      .eq('event_id', id)
      .eq('user_id', rider.id);
    expect(await seen(other, id)).toEqual([other.id]);
    expect(await seen(rider, id)).toEqual([rider.id, other.id].sort());

    // A position of someone not going (a send that raced their leaving) is shown to nobody else.
    await admin
      .from('cruise_positions')
      .insert({ event_id: id, user_id: outsider.id, lat: 30.27, lng: -97.75 });
    expect(await seen(other, id)).not.toContain(outsider.id);

    // Started 13 hours ago: not live any more, whatever the event's own times say.
    const moved = await admin
      .from('events')
      .update({ cruise_started_at: inHours(-13) })
      .eq('id', id);
    expect(moved.error).toBeNull();
    expect((await share(other, id)).error?.code).toBe('55000');
    expect(await seen(rider, id)).toEqual([rider.id]);
  });

  it('a block with the host ends the member’s sharing, either way round', async () => {
    const id = await createCruise(1, true, host3);
    await Promise.all([going(rider, id), going(other, id)]);
    await host3.client.rpc('start_cruise', { p_event_id: id });
    await share(rider, id);

    // The host's block takes the member off Going, and their position with it.
    await host3.client.from('blocks').insert({ blocked_id: rider.id });
    expect(await kept(id)).toEqual([]);
    await host3.client.from('blocks').delete().eq('blocked_id', rider.id);

    // A member who blocks the host can't share on the host's cruise.
    await other.client.from('blocks').insert({ blocked_id: host3.id });
    expect((await share(other, id)).error?.code).toBe('42501');
    await other.client.from('blocks').delete().eq('blocked_id', host3.id);
  });

  it('clearing the route deletes positions, and going live again starts from a clean radar', async () => {
    const id = await createCruise(1, true, host3);
    await going(rider, id);
    await host3.client.rpc('start_cruise', { p_event_id: id });
    await share(rider, id);
    expect(
      (await host3.client.rpc('set_cruise_route', { p_event_id: id, p_route: null })).error,
    ).toBeNull();
    expect(await kept(id)).toEqual([]);

    await host3.client.rpc('set_cruise_route', { p_event_id: id, p_route: route });
    await host3.client.rpc('start_cruise', { p_event_id: id });
    await share(rider, id);
    await host3.client.rpc('end_cruise', { p_event_id: id });
    // A send that landed after the end, say.
    await admin
      .from('cruise_positions')
      .insert({ event_id: id, user_id: rider.id, lat: 30.27, lng: -97.75 });
    await host3.client.rpc('start_cruise', { p_event_id: id });
    expect(await kept(id)).toEqual([]);
  });
});
