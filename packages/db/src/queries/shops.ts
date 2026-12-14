import type { BusinessMembership } from '@carza/shared';
import type { Database } from '../database.types';
import type { Enums, TypedClient } from '../index';
import { getMessages, type MessageView } from './messages';
import type { PostAuthor } from './posts';
import { getBusinessEmail } from './dealers';

/**
 * Every business this person belongs to, with their role and where each of its kinds stands with Carza
 * (null: it never applied for that kind). This is what decides where a business login leads (see
 * businessDestination): it comes from the database, never from anything the person picked.
 */
export async function getMyBusinesses(
  client: TypedClient,
  userId: string,
): Promise<BusinessMembership[]> {
  const { data, error } = await client
    .from('dealership_members')
    .select(
      `role, dealership:dealerships ( id, name, verification_status,
        shop:service_shops ( status ), parts:parts_shops ( status ) )`,
    )
    .eq('user_id', userId);
  if (error) throw error;
  return data
    .flatMap((m) =>
      m.dealership
        ? [
            {
              dealershipId: m.dealership.id,
              name: m.dealership.name,
              role: m.role,
              kinds: {
                dealer: m.dealership.verification_status,
                service: m.dealership.shop?.status ?? null,
                parts: m.dealership.parts?.status ?? null,
              },
            },
          ]
        : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

const LISTING = `dealership_id, slug, name, description, categories, phone, website, address_line1,
  address_line2, city, region, postal_code, opening_hours, timezone, logo_path, cover_path, status,
  paused` as const;

/**
 * A service shop's listing by its slug. RLS returns a listed shop (approved, not paused) to everyone,
 * and any other only to its own team and to Carza: `status` and `paused` say which this is.
 */
export async function getServiceShopBySlug(client: TypedClient, slug: string) {
  const { data, error } = await client
    .from('service_shops')
    .select(LISTING)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** A business's own service listing, for its team. Null if it has none, or it isn't theirs (RLS). */
export async function getServiceShop(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('service_shops')
    .select(LISTING)
    .eq('dealership_id', dealershipId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * A service shop's portfolio: photos and videos of its work, in the shop's own order. RLS shows it
 * exactly when it shows the shop, so a listed shop's is public and any other is its team's and Carza's.
 */
export async function getShopPortfolio(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('service_shop_portfolio')
    .select('id, kind, storage_path, poster_path')
    .eq('dealership_id', dealershipId)
    .order('position');
  if (error) throw error;
  return data;
}

type SearchFn = Database['public']['Functions']['search_service_shops'];
export type SearchServiceShopsArgs = SearchFn['Args'];

// Generated RETURNS TABLE types claim every column is non-null; these can be null in practice.
type Nullable =
  | 'description'
  | 'phone'
  | 'website'
  | 'address_line1'
  | 'address_line2'
  | 'opening_hours'
  | 'logo_path'
  | 'cover_path'
  | 'distance_m';
export type ServiceShopCard = Omit<SearchFn['Returns'][number], Nullable> & {
  [K in Nullable]: SearchFn['Returns'][number][K] | null;
};

/**
 * Listed service shops by service and distance: within the radius of a point, nearest first, or (with
 * no point) all of them by name. One page and the total. The SQL caps the page size and the radius.
 * `total` is null when the page is empty but offset > 0 (past the end: unknown, not zero).
 */
export async function searchServiceShops(client: TypedClient, args: SearchServiceShopsArgs) {
  const { data, error } = await client.rpc('search_service_shops', args);
  if (error) throw error;
  const rows = (data ?? []) as ServiceShopCard[];
  const total = rows[0]?.total_count ?? ((args.p_offset ?? 0) > 0 ? null : 0);
  return { rows, total };
}

const APPLICATION = `
  id, name, phone, website, website_reviewed_at, address_line1, address_line2, city, region,
  postal_code, timezone, verification_status, created_at,
  shop:service_shops (
    slug, name, description, categories, phone, address_line1, address_line2, city, region,
    postal_code, opening_hours, timezone, status, paused, created_at
  ),
  applications:shop_applications (
    kind, legal_name, registration_state, registration_number, representative_name,
    representative_title, review_message, applicant_note, submitted_at, reviewed_at, approved_at
  ),
  other:parts_shops ( status )
` as const;

/**
 * A business with its service shop and the application behind it. RLS shows the business's own row to
 * its members and Carza, the listing to its team and Carza (and to everyone once it is listed), and the
 * application to the business's owner and Carza only: for anyone else it comes back empty. `other` is
 * where its parts shop stands, if it has one: with `verification_status` (its dealership's standing)
 * it says whether this shop is all the business is.
 */
export async function getServiceApplication(client: TypedClient, dealershipId: string) {
  const [{ data, error }, email] = await Promise.all([
    client
      .from('dealerships')
      .select(APPLICATION)
      .eq('id', dealershipId)
      .eq('applications.kind', 'service')
      .maybeSingle(),
    getBusinessEmail(client, dealershipId),
  ]);
  if (error) throw error;
  if (!data?.shop) return null;
  const { applications, shop, ...business } = data;
  return { ...business, email, shop, application: applications[0] ?? null };
}

export type ServiceApplicationView = NonNullable<Awaited<ReturnType<typeof getServiceApplication>>>;

/** Service shops in the given states, newest first, for Carza's review queue. Admins only (RLS). */
export async function getServiceShopsForReview(
  client: TypedClient,
  statuses: Enums<'verification_status'>[],
) {
  const { data, error } = await client
    .from('service_shops')
    .select(
      `dealership_id, name, city, region, timezone, status, paused, categories, created_at,
      business:dealerships ( website, website_reviewed_at,
        applications:shop_applications ( kind, legal_name, registration_state, submitted_at ) )`,
    )
    .in('status', statuses)
    .eq('business.applications.kind', 'service')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.map(({ business, ...shop }) => ({
    ...shop,
    application: business?.applications[0] ?? null,
    /** An approved shop whose business changed its website: hidden until Carza has looked at it. */
    websiteChanged: Boolean(business?.website && !business.website_reviewed_at),
  }));
}

// ---------------------------------------------------------------------------
// Messages between a member and a shop
// ---------------------------------------------------------------------------

export type ServiceThread = {
  conversationId: string;
  shop: { id: string; name: string; slug: string };
  /** In Services right now: its page can be opened. */
  listed: boolean;
  /** The shop still takes messages (it is approved, paused or not). */
  open: boolean;
  lastMessageAt: string;
  unread: boolean;
};

/**
 * The viewer's conversations with service shops, newest first: the member's side. Through a function,
 * not the listings table: a shop that has paused its listing or lost its approval can no longer be
 * read by members, and the thread must still say who it is with. `conversationId` narrows it to one.
 */
export async function getServiceThreads(
  client: TypedClient,
  conversationId?: string,
): Promise<ServiceThread[]> {
  const { data, error } = await client.rpc('my_service_threads', {
    p_conversation_id: conversationId,
  });
  if (error) throw error;
  return data.map((t) => ({
    conversationId: t.conversation_id,
    shop: { id: t.shop_id, name: t.shop_name, slug: t.shop_slug },
    listed: t.listed,
    open: t.open,
    lastMessageAt: t.last_message_at,
    unread: !t.last_read_at || t.last_read_at < t.last_message_at,
  }));
}

/** One conversation with a service shop, for the member who started it. Null if it isn't theirs. */
export async function getServiceThread(
  client: TypedClient,
  conversationId: string,
): Promise<(ServiceThread & { messages: MessageView[]; hasOlder: boolean }) | null> {
  const [thread] = await getServiceThreads(client, conversationId);
  if (!thread) return null;
  return { ...thread, ...(await getMessages(client, conversationId)) };
}

/** Members who wrote to this shop, most recent first. `unread` compares with the team's last read. */
export async function getServiceInquiries(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('conversations')
    .select(
      `id, last_message_at, dealership_last_read_at, lead_status,
      member:profiles!conversations_created_by_fkey ( username, display_name, avatar_path, badge )`,
    )
    .eq('service_shop_id', dealershipId)
    .order('last_message_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((c) => ({
    id: c.id,
    /** Nobody on the team has answered yet. */
    unanswered: c.lead_status === 'new',
    lastMessageAt: c.last_message_at,
    unread: !c.dealership_last_read_at || c.dealership_last_read_at < c.last_message_at,
    member: c.member,
  }));
}

/**
 * One inquiry, for the shop's team: the member, the newest messages, and who is on the team (so a
 * colleague's replies read as the shop's). RLS returns it only to the team of an approved shop it
 * belongs to. Null otherwise.
 */
export async function getServiceInquiry(client: TypedClient, conversationId: string) {
  const { data: conv, error } = await client
    .from('conversations')
    .select(
      `id, service_shop_id, created_at,
      member:profiles!conversations_created_by_fkey ( id, username, display_name, avatar_path, badge )`,
    )
    .eq('id', conversationId)
    .not('service_shop_id', 'is', null)
    .maybeSingle();
  if (error) throw error;
  if (!conv?.service_shop_id) return null;

  const [team, page] = await Promise.all([
    client.from('dealership_members').select('user_id').eq('dealership_id', conv.service_shop_id),
    getMessages(client, conversationId),
  ]);
  if (team.error) throw team.error;
  return {
    id: conv.id,
    dealershipId: conv.service_shop_id,
    startedAt: conv.created_at,
    member: conv.member as PostAuthor | null,
    teamIds: team.data.map((m) => m.user_id),
    ...page,
  };
}
