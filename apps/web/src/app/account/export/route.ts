import { NextResponse } from 'next/server';
import type { TypedClient } from '@carza/db';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Rows asked for at a time. The API may hand back fewer (its `max_rows`): a list ends at an empty page. */
const PAGE = 1000;
/** Requests one section may cost. Past that the file names the section as cut short. */
const MAX_REQUESTS = 50;
/** Conversations named in one request for their messages: few enough to fit in its address. */
const CHUNK = 50;

type Failure = { code?: string };
type Rows<T> = { data: T[] | null; error: Failure | null };
type Section = { data: unknown; error: Failure | null; cutShort?: boolean };

/**
 * Every row of a list, however long: a copy of someone's data that stops at their thousandth post is
 * not a copy. `page` asks for rows `from`..`to` of a query whose order is fixed. `budget` is what the
 * whole section may still spend, so one member's file can't cost without limit.
 */
async function all<T>(
  page: (from: number, to: number) => PromiseLike<Rows<T>>,
  budget = { left: MAX_REQUESTS },
) {
  const rows: T[] = [];
  while (budget.left-- > 0) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error || !data) return { data: null, error: error ?? { code: 'no_rows' } };
    if (!data.length) return { data: rows, error: null };
    rows.push(...data);
  }
  return { data: rows, error: null, cutShort: true };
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
      .select(
        `last_read_at, archived_at,
         conversation:conversations (
           id, created_at, created_by, listing_id, dealership_id, service_shop_id, dm_low, dm_high,
           last_message_at
         )`,
      )
      .eq('user_id', uid)
      .order('conversation_id')
      .range(from, to),
  );
  if (places.error || !places.data)
    return { conversations: places, messages: places, own: new Set<string>() };
  const conversations = places.data.flatMap((p) =>
    p.conversation
      ? [{ ...p.conversation, last_read_at: p.last_read_at, archived_at: p.archived_at }]
      : [],
  );
  const ids = conversations.map((c) => c.id);
  // A business answers as one: who on its team wrote a reply is the business's to know.
  const withBusiness = new Set(
    conversations.filter((c) => c.dealership_id || c.service_shop_id).map((c) => c.id),
  );
  const budget = { left: MAX_REQUESTS };
  const messages = [];
  let cutShort = false;
  for (let i = 0; i < ids.length && !cutShort; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const part = await all(
      (from, to) =>
        supabase
          .from('messages')
          .select('id, conversation_id, sender_id, body, created_at')
          .in('conversation_id', chunk)
          .order('created_at')
          .order('id')
          .range(from, to),
      budget,
    );
    if (part.error || !part.data)
      return { conversations: part, messages: part, own: new Set<string>() };
    messages.push(...part.data);
    cutShort = part.cutShort === true;
  }
  return {
    conversations: { data: conversations, error: null, cutShort: places.cutShort },
    messages: {
      data: messages.map((m) =>
        withBusiness.has(m.conversation_id) && m.sender_id !== uid ? { ...m, sender_id: null } : m,
      ),
      error: null,
      cutShort: cutShort || places.cutShort,
    },
    own: new Set(ids),
  };
}

/** What stays of a notification's details when the rest is a customer's: what it is about, and when. */
const PLAIN_DETAILS = new Set(['to_dealer', 'kind', 'confirmed_time', 'rescheduled']);

/**
 * A notification sent to someone as one of a business's team (a customer's message, test drive or
 * offer) stays in their file: that it came, and when. The customer's name, words and numbers in it
 * are the customer's and the business's, like the inbox itself, so only its ids and plain facts are
 * kept. A message notification counts as the team's unless the conversation is one of this person's
 * own (`own`): older ones carry no mark of whom they were for.
 */
function withoutCustomerDetails<T extends { type: string; data: unknown }>(
  notification: T,
  own: Set<string>,
): T {
  const { type, data } = notification;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return notification;
  const details = data as Record<string, unknown>;
  const theirOwnThread =
    typeof details.conversation_id === 'string' && own.has(details.conversation_id);
  if (!details.to_dealer && (type !== 'new_message' || theirOwnThread)) return notification;
  return {
    ...notification,
    data: Object.fromEntries(
      Object.entries(details).filter(([key]) => key.endsWith('_id') || PLAIN_DETAILS.has(key)),
    ),
  };
}

/** Which push service a device is signed up with: the address itself is the device's, and no use in a file. */
function pushService(endpoint: string) {
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

/**
 * Downloads what Carza stores about the signed-in user, as JSON. Runs as the user (RLS applies), and
 * every list is asked for by the user's own id as well: what someone may read is wider than what is
 * theirs (an admin reads every report, a business's team its whole inbox).
 *
 * Not in the file, because nothing lets a member read them: the record of emails Carza sent them, and
 * which reels they have watched. Not in it either: what they did as one of a business's team (the
 * business's records), and the photos and videos themselves (the file has where each is stored).
 */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });

  const supabase = await createClient();
  const uid = user.id;
  // First, because a notification is read against the conversations that are theirs.
  const talk = await ownConversations(supabase, uid);
  const sections: Record<string, PromiseLike<Section> | Section> = {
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
    // Private events you're on the guest list of (and whether you're one of their admins).
    eventInvites: all((from, to) =>
      supabase
        .from('event_invites')
        .select('event_id, invited_by, is_admin, created_at')
        .eq('user_id', uid)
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
    // Their reviews of catalog parts: the stars and the comment, and when each was written and last
    // changed.
    partReviews: all((from, to) =>
      supabase
        .from('part_reviews')
        .select('id, part_id, rating, body, created_at, updated_at')
        .eq('author_id', uid)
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
    // The 3D models Carza has published for their vehicles: which vehicle, the file's size, when it
    // was added and last changed. Not the file or where it is kept: the model is Carza's own work.
    // One that isn't published can be read by Carza's admins only, so it is in no one else's file.
    collectionVehicleModels: all((from, to) =>
      supabase
        .from('collection_vehicle_models')
        .select('id, vehicle_id, bytes, status, created_at, updated_at')
        .eq('owner_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    collectionValues: ownCollectionValues(supabase, uid),
    // The cars they have listed themselves, each with its vehicle, its photos, and the ZIP code and
    // phone number they gave for it (`place`). Not the cars of a dealership they work for: a car has
    // one seller, and those are the business's.
    listings: all((from, to) =>
      supabase
        .from('listings')
        .select(
          `id, status, condition, price_cents, description, city, region, created_at, published_at, sold_at,
           vehicle:vehicles!listings_vehicle_id_fkey (
             year, make_id, model_id, trim_level, mileage, vin, body_style, drivetrain, transmission,
             fuel_type, exterior_color, interior_color
           ),
           photos:listing_photos ( storage_path, position, width, height, created_at ),
           place:listing_private_locations ( postal_code, phone )`,
        )
        .eq('seller_user_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ).then((list) =>
      list.data
        ? {
            ...list,
            data: list.data.map((l) => ({
              ...l,
              photos: [...l.photos].sort((a, b) => a.position - b.position),
            })),
          }
        : list,
    ),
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
    // The recent car searches the Marketplace's search screen keeps with the account (five at most).
    recentCarSearches: supabase
      .from('vehicle_search_recents')
      .select('searches, updated_at')
      .eq('user_id', uid)
      .maybeSingle(),
    // Where they last were on a cruise they're sharing on (only while it's live; deleted when it ends).
    cruisePositions: all((from, to) =>
      supabase
        .from('cruise_positions')
        .select('event_id, lat, lng, updated_at')
        .eq('user_id', uid)
        .order('event_id')
        .range(from, to),
    ),
    coastalDrive: supabase
      .from('game_scores')
      .select('best_score, best_at, removed_at, created_at')
      .eq('user_id', uid)
      .maybeSingle(),
    // The devices that get their alerts: with which push service, and since when.
    devices: all((from, to) =>
      supabase
        .from('push_subscriptions')
        .select('id, endpoint, created_at')
        .eq('user_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ).then((list) =>
      list.data
        ? {
            ...list,
            data: list.data.map(({ endpoint, ...device }) => ({
              ...device,
              service: pushService(endpoint),
            })),
          }
        : list,
    ),
    notifications: all((from, to) =>
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', uid)
        .order('created_at')
        .order('id')
        .range(from, to),
    ).then((list) =>
      list.data
        ? { ...list, data: list.data.map((n) => withoutCustomerDetails(n, talk.own)) }
        : list,
    ),
    conversations: talk.conversations,
    messages: talk.messages,
  };
  const answers = await Promise.all(
    Object.entries(sections).map(async ([key, query]) => [key, await query] as const),
  );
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
    // Sections that were longer than the file holds, if any: the rest is there to ask Carza for.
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
