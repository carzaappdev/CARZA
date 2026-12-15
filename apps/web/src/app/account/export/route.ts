import { NextResponse } from 'next/server';
import type { TypedClient } from '@carza/db';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** The API hands back at most this many rows at a time (`max_rows` in supabase/config.toml). */
const PAGE = 1000;
/** Where a list stops: fifty thousand rows. Longer than that, the file says the list is cut short. */
const MAX_PAGES = 50;
/** Ids named in one request: few enough to fit in its address. */
const CHUNK = 50;

type Failure = { code?: string };
type Rows<T> = { data: T[] | null; error: Failure | null };
type Section = { data: unknown; error: Failure | null; cutShort?: boolean };

/**
 * Every row of a list, however long. Asked for a thousand at a time: a copy of someone's data that
 * stops at their thousandth post is not a copy. `page` asks for rows `from`..`to` of a query whose
 * order is fixed.
 */
async function all<T>(page: (from: number, to: number) => PromiseLike<Rows<T>>) {
  const rows: T[] = [];
  for (let n = 0; n < MAX_PAGES; n++) {
    const { data, error } = await page(n * PAGE, (n + 1) * PAGE - 1);
    if (error || !data) return { data: null, error: error ?? { code: 'no_rows' } };
    rows.push(...data);
    if (data.length < PAGE) return { data: rows, error: null };
  }
  return { data: rows, error: null, cutShort: true };
}

/** The same, for rows that belong to a set of ids: `page` is asked for one handful of ids at a time. */
async function allOf<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<Rows<T>>,
) {
  const rows: T[] = [];
  let cutShort = false;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const part = await all<T>((from, to) => page(chunk, from, to));
    if (part.error || !part.data) return { data: null, error: part.error ?? { code: 'no_rows' } };
    rows.push(...part.data);
    cutShort ||= part.cutShort === true;
  }
  return { data: rows, error: null, cutShort };
}

/**
 * The values a Creator entered for their collections and vehicles, shared or not, shaped like a query
 * result. Nobody can select that column, so they come from the owner-only function: one call per
 * collection (20 at most). A row without a `vehicle_id` is the collection's own value.
 */
async function ownCollectionValues(supabase: TypedClient, uid: string) {
  const { data: collections, error } = await supabase
    .from('collections')
    .select('id')
    .eq('owner_id', uid);
  if (error) return { data: null, error };
  const results = await Promise.all(
    collections.map((c) => supabase.rpc('my_collection_values', { p_collection_id: c.id })),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { data: null, error: failed.error };
  return {
    data: results.flatMap((r, i) =>
      (r.data ?? []).map((row) => ({ collection_id: collections[i]?.id, ...row })),
    ),
    error: null,
  };
}

/**
 * The conversations this person is in, and every message in them, theirs and the other side's (they
 * can read both in the app). Found through their own place in each conversation, not through what
 * they are allowed to read: someone on a business's team can read that business's whole inbox, and
 * its customers' messages are not theirs to take away.
 */
async function ownConversations(supabase: TypedClient, uid: string) {
  const places = await all((from, to) =>
    supabase
      .from('conversation_participants')
      .select('conversation_id, last_read_at, archived_at')
      .eq('user_id', uid)
      .order('conversation_id')
      .range(from, to),
  );
  if (places.error || !places.data) return { conversations: places, messages: places };
  const ids = places.data.map((p) => p.conversation_id);
  const [threads, messages] = await Promise.all([
    allOf(ids, (chunk, from, to) =>
      supabase
        .from('conversations')
        .select(
          'id, created_at, created_by, listing_id, dealership_id, service_shop_id, dm_low, dm_high, last_message_at',
        )
        .in('id', chunk)
        .order('id')
        .range(from, to),
    ),
    allOf(ids, (chunk, from, to) =>
      supabase
        .from('messages')
        .select('id, conversation_id, sender_id, body, created_at')
        .in('conversation_id', chunk)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
  ]);
  if (threads.error || !threads.data) return { conversations: threads, messages };
  const place = new Map(places.data.map((p) => [p.conversation_id, p]));
  return {
    conversations: {
      ...threads,
      data: threads.data.map((t) => ({
        ...t,
        last_read_at: place.get(t.id)?.last_read_at ?? null,
        archived_at: place.get(t.id)?.archived_at ?? null,
      })),
    },
    messages,
  };
}

/**
 * The cars this person has listed themselves, each with its vehicle, its photos, and the ZIP code and
 * phone number they gave for it. Not the cars of a dealership they work for: those are the business's.
 */
async function ownListings(supabase: TypedClient, uid: string) {
  const listings = await all((from, to) =>
    supabase
      .from('listings')
      .select(
        `id, status, condition, price_cents, description, city, region, created_at, published_at, sold_at,
         vehicle:vehicles!listings_vehicle_id_fkey (
           year, make_id, model_id, trim_level, mileage, vin, body_style, drivetrain, transmission,
           fuel_type, exterior_color, interior_color
         ),
         photos:listing_photos ( storage_path, position, width, height, created_at )`,
      )
      .eq('seller_user_id', uid)
      .order('created_at')
      .order('id')
      .range(from, to),
  );
  if (listings.error || !listings.data) return listings;
  const places = await allOf(
    listings.data.map((l) => l.id),
    (chunk, from, to) =>
      supabase
        .from('listing_private_locations')
        .select('listing_id, postal_code, phone, updated_at')
        .in('listing_id', chunk)
        .order('listing_id')
        .range(from, to),
  );
  if (places.error || !places.data) return places;
  const place = new Map(places.data.map((p) => [p.listing_id, p]));
  return {
    ...listings,
    data: listings.data.map((l) => ({
      ...l,
      postal_code: place.get(l.id)?.postal_code ?? null,
      phone: place.get(l.id)?.phone ?? null,
    })),
  };
}

/**
 * A notification about a message sent to a business this person works for carries the customer's
 * name and first words. Those are the customer's and the business's, like the inbox itself: the
 * notification stays in the file (that it came, and when) without them. A direct message to the
 * person is theirs, and keeps both.
 */
function withoutCustomerWords<T extends { data: unknown }>(notification: T): T {
  const { data } = notification;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return notification;
  if (!('to_dealer' in data) || !data.to_dealer) return notification;
  return {
    ...notification,
    data: Object.fromEntries(
      Object.entries(data).filter(([key]) => key !== 'preview' && key !== 'sender_name'),
    ),
  };
}

/**
 * Downloads what Carza stores about the signed-in user, as JSON. Runs as the user (RLS applies), and
 * every list is asked for by the user's own id as well: what someone may read is wider than what is
 * theirs (an admin reads every report, a business's team its whole inbox).
 *
 * Not in the file, because nothing lets a member read them: the record of emails Carza sent them, and
 * which reels they have watched. The Privacy Policy says how to ask for those.
 */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });

  const supabase = await createClient();
  const uid = user.id;
  const sections: Record<string, PromiseLike<Section>> = {
    profile: supabase.from('profiles').select('*').eq('id', uid).single(),
    privateProfile: supabase
      .from('profile_private')
      .select('postal_code, email_off, push_muted, onboarded_at, updated_at')
      .eq('user_id', uid)
      .maybeSingle(),
    posts: all((from, to) =>
      supabase
        .from('posts')
        .select('*')
        .eq('author_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    postLikes: all((from, to) =>
      supabase
        .from('post_likes')
        .select('*')
        .eq('user_id', uid)
        .order('created_at')
        .order('post_id')
        .range(from, to),
    ),
    following: all((from, to) =>
      supabase
        .from('follows')
        .select('followee_id, created_at')
        .eq('follower_id', uid)
        .order('followee_id')
        .range(from, to),
    ),
    followers: all((from, to) =>
      supabase
        .from('follows')
        .select('follower_id, created_at')
        .eq('followee_id', uid)
        .order('follower_id')
        .range(from, to),
    ),
    events: all((from, to) =>
      supabase
        .from('events')
        .select('*')
        .eq('host_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    rsvps: all((from, to) =>
      supabase
        .from('event_rsvps')
        .select('*')
        .eq('user_id', uid)
        .order('created_at')
        .order('event_id')
        .range(from, to),
    ),
    eventCars: all((from, to) =>
      supabase
        .from('event_rsvp_cars')
        .select('event_id, car_id, created_at')
        .eq('user_id', uid)
        .order('event_id')
        .order('car_id')
        .range(from, to),
    ),
    reels: all((from, to) =>
      supabase
        .from('reels')
        .select('*')
        .eq('author_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    reelLikes: all((from, to) =>
      supabase
        .from('reel_likes')
        .select('*')
        .eq('user_id', uid)
        .order('created_at')
        .order('reel_id')
        .range(from, to),
    ),
    garage: all((from, to) =>
      supabase
        .from('garage_cars')
        .select('*')
        .eq('owner_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    garageMods: all((from, to) =>
      supabase
        .from('garage_mods')
        .select('id, car_id, category, name, created_at')
        .eq('owner_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    // These two name their columns: `*` is refused there (the value entries aren't selectable).
    collections: all((from, to) =>
      supabase
        .from('collections')
        .select('id, name, description, show_value, created_at, updated_at')
        .eq('owner_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    collectionVehicles: all((from, to) =>
      supabase
        .from('collection_vehicles')
        .select(
          'id, collection_id, name, year, show_value, photo_front, photo_side, photo_rear, photo_top, created_at, updated_at',
        )
        .eq('owner_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    collectionValues: ownCollectionValues(supabase, uid),
    listings: ownListings(supabase, uid),
    savedCars: all((from, to) =>
      supabase
        .from('saved_listings')
        .select('listing_id, created_at')
        .eq('user_id', uid)
        .order('created_at')
        .order('listing_id')
        .range(from, to),
    ),
    testDrives: all((from, to) =>
      supabase
        .from('test_drive_requests')
        .select(
          'id, listing_id, dealership_id, status, proposed_times, requester_note, dealer_note, confirmed_time, confirmed_end, duration_minutes, created_at, updated_at',
        )
        .eq('requester_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    reports: all((from, to) =>
      supabase
        .from('reports')
        .select('id, target_type, target_id, reason, details, status, created_at, resolved_at')
        .eq('reporter_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    blocks: all((from, to) =>
      supabase
        .from('blocks')
        .select('blocked_id, created_at')
        .eq('blocker_id', uid)
        .order('blocked_id')
        .range(from, to),
    ),
    // The businesses they are on the team of, and as what. The business's own records are its own.
    businesses: all((from, to) =>
      supabase
        .from('dealership_members')
        .select('dealership_id, role, created_at')
        .eq('user_id', uid)
        .order('dealership_id')
        .range(from, to),
    ),
    coastalDrive: supabase
      .from('game_scores')
      .select('best_score, best_at, created_at')
      .eq('user_id', uid)
      .maybeSingle(),
    // The devices that get their alerts: which push service, and since when. Not the keys.
    devices: all((from, to) =>
      supabase
        .from('push_subscriptions')
        .select('id, endpoint, created_at')
        .eq('user_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    notifications: all((from, to) =>
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ).then((list) => (list.data ? { ...list, data: list.data.map(withoutCustomerWords) } : list)),
  };
  const [entries, talk] = await Promise.all([
    Promise.all(Object.entries(sections).map(async ([key, query]) => [key, await query] as const)),
    ownConversations(supabase, uid),
  ]);
  const answers: (readonly [string, Section])[] = [
    ...entries,
    ['conversations', talk.conversations],
    ['messages', talk.messages],
  ];
  const failed = answers.find(([, r]) => r.error);
  if (failed) {
    console.error('export failed', {
      section: failed[0],
      code: failed[1].error?.code,
      userId: uid,
    });
    return NextResponse.json({ error: 'Couldn’t build your export. Try again.' }, { status: 500 });
  }

  const cutShort = answers.filter(([, r]) => r.cutShort).map(([key]) => key);
  const body = {
    exportedAt: new Date().toISOString(),
    account: { id: uid, email: user.email ?? null, createdAt: user.created_at },
    ...Object.fromEntries(answers.map(([key, r]) => [key, r.data])),
    // Lists that were longer than the file holds, if any: the rest is there to ask Carza for.
    ...(cutShort.length ? { cutShort } : {}),
  };
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="carza-data-${date}.json"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
