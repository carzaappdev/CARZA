import { cruiseRouteSchema, cruiseSummarySchema, distanceMiles, type LatLng } from '@carza/shared';
import type { Tables, TypedClient } from '../index';
import type { GarageCar } from './garage';
import type { PostAuthor } from './posts';

const EVENT_FIELDS = `
  id, title, description, starts_at, ends_at, timezone, venue_name, address, postal_code, city, region,
  cover_path, capacity, going_count, cancelled_at, created_at, is_private,
  host:profiles!events_host_id_fkey ( id, username, display_name, avatar_path, badge )
` as const;

export type EventSummary = Pick<
  Tables<'events'>,
  | 'id'
  | 'title'
  | 'description'
  | 'starts_at'
  | 'ends_at'
  | 'timezone'
  | 'venue_name'
  | 'address'
  | 'postal_code'
  | 'city'
  | 'region'
  | 'cover_path'
  | 'capacity'
  | 'going_count'
  | 'cancelled_at'
  | 'created_at'
  | 'is_private'
> & { host: PostAuthor | null };

/** Upcoming events, soonest first; within `radiusMiles` of a point when one is given. */
export async function getUpcomingEvents(
  client: TypedClient,
  near: { lat: number; lng: number; radiusMiles: number } | null,
): Promise<EventSummary[]> {
  const { data, error } = await client
    .rpc(
      'upcoming_events',
      near ? { p_lat: near.lat, p_lng: near.lng, p_radius_miles: near.radiusMiles } : {},
    )
    .select(EVENT_FIELDS);
  if (error) throw error;
  return data;
}

/** Events the user is going to that haven't ended, soonest first. */
export async function getMyUpcomingEvents(
  client: TypedClient,
  userId: string,
): Promise<EventSummary[]> {
  const { data, error } = await client
    .from('event_rsvps')
    .select(`event:events!inner ( ${EVENT_FIELDS} )`)
    .eq('user_id', userId)
    .is('event.cancelled_at', null)
    // An event without an end time counts as over 6 hours after it starts (same rule as the database).
    .gt('event.starts_at', new Date(Date.now() - 6 * 3_600_000).toISOString())
    .limit(100);
  if (error) throw error;
  return data.map((r) => r.event).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** Events the user hosts, newest start first: upcoming, past and cancelled. */
export async function getHostedEvents(
  client: TypedClient,
  userId: string,
): Promise<EventSummary[]> {
  const { data, error } = await client
    .from('events')
    .select(EVENT_FIELDS)
    .eq('host_id', userId)
    .order('starts_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}

/** Which of `eventIds` the user is going to. */
export async function getRsvpdEventIds(client: TypedClient, userId: string, eventIds: string[]) {
  if (!eventIds.length) return new Set<string>();
  const { data, error } = await client
    .from('event_rsvps')
    .select('event_id')
    .eq('user_id', userId)
    .in('event_id', eventIds);
  if (error) throw error;
  return new Set(data.map((r) => r.event_id));
}

/** Miles from `from` to each event's ZIP centroid (the same point "near you" searches use). */
export async function getEventDistances(
  client: TypedClient,
  from: LatLng,
  events: Pick<EventSummary, 'id' | 'postal_code'>[],
) {
  const codes = [...new Set(events.map((e) => e.postal_code))];
  const out = new Map<string, number>();
  if (!codes.length) return out;
  const { data, error } = await client
    .from('postal_codes')
    .select('code, lat, lng')
    .in('code', codes);
  if (error) throw error;
  const points = new Map(data.map((p) => [p.code, p]));
  for (const e of events) {
    const p = points.get(e.postal_code);
    if (p) out.set(e.id, distanceMiles(from, p));
  }
  return out;
}

/** The ZIP whose centroid is closest to a point (within ~70 miles), for "Near Austin, TX" labels. */
export async function getNearestPostalCode(client: TypedClient, at: LatLng) {
  for (const box of [0.15, 1]) {
    const { data, error } = await client
      .from('postal_codes')
      .select('code, city, region, lat, lng')
      .gte('lat', at.lat - box)
      .lte('lat', at.lat + box)
      .gte('lng', at.lng - box * 1.3)
      .lte('lng', at.lng + box * 1.3)
      .limit(1000);
    if (error) throw error;
    if (data.length) {
      return data.reduce((best, p) => (distanceMiles(at, p) < distanceMiles(at, best) ? p : best));
    }
  }
  return null;
}

/**
 * One event with the first attendees, whether the viewer is going and, for a cruise, its route without
 * the line (`getCruiseRoute` has the whole route).
 */
export async function getEvent(client: TypedClient, id: string, viewerId: string | null) {
  const { data: row, error } = await client
    .from('events')
    .select(
      `${EVENT_FIELDS}, cruise_started_at, cruise_ended_at, cruise_stops:cruise_route->stops,
      cruise_distance:cruise_route->distanceM, cruise_duration:cruise_route->durationS`,
    )
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const { cruise_stops, cruise_distance, cruise_duration, ...event } = row;
  const cruise = cruiseSummarySchema.safeParse({
    stops: cruise_stops,
    distanceM: cruise_distance,
    durationS: cruise_duration,
  });

  const [attendees, mine, invite] = await Promise.all([
    client
      .from('event_rsvps')
      .select(
        'user:profiles!event_rsvps_user_id_fkey ( id, username, display_name, avatar_path, badge )',
      )
      .eq('event_id', id)
      .order('created_at', { ascending: true })
      .limit(24),
    viewerId
      ? client
          .from('event_rsvps')
          .select('event_id')
          .eq('event_id', id)
          .eq('user_id', viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // On a private event: whether the viewer is on the guest list, and one of its admins.
    viewerId && event.is_private
      ? client
          .from('event_invites')
          .select('is_admin')
          .eq('event_id', id)
          .eq('user_id', viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (attendees.error) throw attendees.error;
  if (mine.error) throw mine.error;
  if (invite.error) throw invite.error;
  const [cars, viewerCars] = await Promise.all([
    getEventCars(client, id),
    // Fetched on their own so a big meet's list limit can't hide (and then drop) the viewer's picks.
    viewerId && mine.data
      ? client.from('event_rsvp_cars').select('car_id').eq('event_id', id).eq('user_id', viewerId)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (viewerCars.error) throw viewerCars.error;
  return {
    ...event,
    cruise: cruise.success ? cruise.data : null,
    attendees: attendees.data.flatMap((r) => (r.user ? [r.user] : [])),
    viewerGoing: mine.data !== null,
    viewerIsGuest: invite.data !== null,
    viewerIsAdmin: invite.data?.is_admin ?? false,
    cars,
    viewerCarIds: viewerCars.data.map((c) => c.car_id),
    friendsGoing: viewerId ? await getFriendsGoing(client, id, viewerId) : [],
  };
}

/** A cruise's whole route, line included, for the radar and the host's editor; null when it has none. */
export async function getCruiseRoute(client: TypedClient, eventId: string) {
  const { data, error } = await client
    .from('events')
    .select('cruise_route')
    .eq('id', eventId)
    .maybeSingle();
  if (error) throw error;
  const route = cruiseRouteSchema.safeParse(data?.cruise_route);
  return route.success ? route.data : null;
}

export type EventCar = Pick<
  GarageCar,
  'id' | 'year' | 'make' | 'model' | 'nickname' | 'photoPath'
> & {
  owner: PostAuthor;
};

/** Cars guests are bringing, in the order they were added (up to 60 shown). */
async function getEventCars(client: TypedClient, eventId: string): Promise<EventCar[]> {
  const { data, error } = await client
    .from('event_rsvp_cars')
    .select(
      `car:garage_cars!event_rsvp_cars_car_id_user_id_fkey (
        id, year, nickname, photo_path,
        make:vehicle_makes ( name ), model:vehicle_models ( name ),
        owner:profiles!garage_cars_owner_id_fkey ( id, username, display_name, avatar_path, badge )
      )`,
    )
    .eq('event_id', eventId)
    .order('created_at', { ascending: true })
    .limit(60);
  if (error) throw error;
  return data.flatMap(({ car }): EventCar[] =>
    car?.owner
      ? [
          {
            id: car.id,
            year: car.year,
            make: car.make?.name ?? '',
            model: car.model?.name ?? '',
            nickname: car.nickname,
            photoPath: car.photo_path,
            owner: car.owner,
          },
        ]
      : [],
  );
}

/** People the viewer follows who are going (up to 500 guests checked, which covers any meet). */
async function getFriendsGoing(client: TypedClient, eventId: string, viewerId: string) {
  const { data: guests, error } = await client
    .from('event_rsvps')
    .select('user_id')
    .eq('event_id', eventId)
    .neq('user_id', viewerId)
    .limit(500);
  if (error) throw error;
  if (!guests.length) return [];
  const { data, error: fErr } = await client
    .from('follows')
    .select(
      'followee:profiles!follows_followee_id_fkey ( id, username, display_name, avatar_path, badge )',
    )
    .eq('follower_id', viewerId)
    .in(
      'followee_id',
      guests.map((g) => g.user_id),
    )
    .limit(20);
  if (fErr) throw fErr;
  return data.flatMap((f): PostAuthor[] => (f.followee ? [f.followee] : []));
}

export type EventDetail = NonNullable<Awaited<ReturnType<typeof getEvent>>>;

/**
 * A private event's guest list and its link, for the host and the event's admins (the database
 * shows anyone else only their own place on it). Oldest invite first.
 */
export async function getEventGuests(client: TypedClient, eventId: string) {
  const [guests, going, link] = await Promise.all([
    client
      .from('event_invites')
      .select(
        'is_admin, user:profiles!event_invites_user_id_fkey ( id, username, display_name, avatar_path, badge )',
      )
      .eq('event_id', eventId)
      .order('created_at', { ascending: true })
      .limit(500),
    client.from('event_rsvps').select('user_id').eq('event_id', eventId).limit(10000),
    client.from('event_invite_links').select('token').eq('event_id', eventId).maybeSingle(),
  ]);
  if (guests.error) throw guests.error;
  if (going.error) throw going.error;
  if (link.error) throw link.error;
  const goingIds = new Set(going.data.map((r) => r.user_id));
  return {
    guests: guests.data.flatMap((g) =>
      g.user ? [{ ...g.user, isAdmin: g.is_admin, going: goingIds.has(g.user.id) }] : [],
    ),
    linkToken: link.data?.token ?? null,
  };
}

export type EventGuest = Awaited<ReturnType<typeof getEventGuests>>['guests'][number];

/** The host of a private event the viewer can't see, for its locked page; null otherwise. */
export async function getPrivateEventHost(client: TypedClient, eventId: string) {
  const { data, error } = await client
    .rpc('private_event_host', { p_event_id: eventId })
    .maybeSingle();
  if (error) throw error;
  return data;
}
