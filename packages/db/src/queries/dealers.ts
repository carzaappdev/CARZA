import type { DealerMembership } from '@carza/shared';
import type { Enums, TypedClient } from '../index';
import type { ListingSummary } from './listings';

// The generated types list every column of `dealerships`. Three of them the API does not hand out:
// `email`, `created_by` and `verified_at`. Selecting one, or `*`, is refused with 42501.
const DEALERSHIP_FIELDS =
  'id, slug, name, description, phone, website, website_reviewed_at, address_line1, address_line2, city, region, postal_code, timezone, logo_path, cover_path, opening_hours, verification_status' as const;

/**
 * A business's email address. It is for the business's own team and for Carza: the database answers
 * anyone else with nothing. Read through a function, not from the row: the column is not public.
 */
export async function getBusinessEmail(
  client: TypedClient,
  dealershipId: string,
): Promise<string | null> {
  const { data, error } = await client.rpc('dealership_email', { p_dealership_id: dealershipId });
  if (error) throw error;
  return data;
}

/**
 * A dealership's public profile. RLS shows verified dealerships to everyone, others to their members.
 * A business that never applied to sell cars (its standing as a dealer is empty) is not a dealership
 * and has no such page, whoever asks.
 */
export async function getDealershipBySlug(client: TypedClient, slug: string) {
  const { data, error } = await client
    .from('dealerships')
    .select(DEALERSHIP_FIELDS)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return asDealership(data);
}

/** The row as a dealership (its standing as a dealer is known), or null for any other business. */
function asDealership<T extends { verification_status: Enums<'verification_status'> | null }>(
  row: T | null,
) {
  return row?.verification_status ? { ...row, verification_status: row.verification_status } : null;
}

/** The cars a dealership has for sale, newest first. */
export async function getDealershipListings(
  client: TypedClient,
  dealershipId: string,
): Promise<ListingSummary[]> {
  const { data, error } = await client
    .from('listings')
    .select(
      `id, status, condition, price_cents, city, region, published_at, created_at,
      vehicle:vehicles!listings_vehicle_id_fkey (
        year, trim_level, mileage,
        model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
      ),
      photos:listing_photos ( storage_path ),
      dealership:dealerships!listings_seller_dealership_id_fkey ( name )`,
    )
    .eq('seller_dealership_id', dealershipId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(200)
    // The cover alone: a car can have 30 photos.
    .order('position', { referencedTable: 'photos' })
    .limit(1, { referencedTable: 'photos' });
  if (error) throw error;
  return data.map((l) => ({
    listing_id: l.id,
    status: l.status,
    price_cents: l.price_cents,
    condition: l.condition,
    city: l.city,
    region: l.region,
    published_at: l.published_at ?? l.created_at,
    year: l.vehicle.year,
    make_name: l.vehicle.model.make.name,
    model_name: l.vehicle.model.name,
    trim_level: l.vehicle.trim_level,
    mileage: l.vehicle.mileage,
    photo_path: l.photos[0]?.storage_path ?? null,
    seller_type: 'dealer',
    seller_name: l.dealership?.name ?? '',
    distance_m: null,
  }));
}

export type DealerTeamMember = {
  id: string;
  /** Null for someone Carza has suspended: only Carza sees who they are. */
  member: { username: string; display_name: string } | null;
  role: Enums<'dealer_role'>;
  since: string;
};

/** Who can manage a dealership. Only its members can read this (RLS). */
export async function getDealershipTeam(
  client: TypedClient,
  dealershipId: string,
): Promise<DealerTeamMember[]> {
  const { data, error } = await client
    .from('dealership_members')
    .select(
      'id:user_id, role, since:created_at, member:profiles!dealership_members_user_id_fkey ( username, display_name )',
    )
    .eq('dealership_id', dealershipId)
    .order('created_at');
  if (error) throw error;
  return data;
}

const CAR = `listing:listings ( id, vehicle:vehicles!listings_vehicle_id_fkey (
  year, model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) ) ) )` as const;

const carName = (l: {
  vehicle: { year: number; model: { name: string; make: { name: string } } };
}) => `${l.vehicle.year} ${l.vehicle.model.make.name} ${l.vehicle.model.name}`;

/**
 * Buyer conversations with a dealership, most recent first. `unread` compares with the team's last
 * read. A member's conversation with the same business's service shop is not a lead: see
 * getServiceInquiries.
 */
export async function getDealershipLeads(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('conversations')
    .select(
      `id, last_message_at, dealership_last_read_at, lead_status,
      buyer:profiles!conversations_created_by_fkey ( username, display_name, avatar_path, badge ), ${CAR}`,
    )
    .eq('dealership_id', dealershipId)
    .is('service_shop_id', null)
    .order('last_message_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((c) => ({
    id: c.id,
    status: c.lead_status,
    lastMessageAt: c.last_message_at,
    unread: !c.dealership_last_read_at || c.dealership_last_read_at < c.last_message_at,
    buyer: c.buyer,
    car: c.listing ? carName(c.listing) : null,
    listingId: c.listing?.id ?? null,
  }));
}

/** Test drive requests for a dealership's cars, newest first. */
export async function getDealershipTestDrives(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('test_drive_requests')
    .select(
      `id, status, proposed_times, confirmed_time, requester_note, dealer_note, created_at,
      requester:profiles!test_drive_requests_requester_id_fkey ( id, display_name ), ${CAR}`,
    )
    .eq('dealership_id', dealershipId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;

  // Each buyer's thread about that car, when they have one.
  const cars = [...new Set(data.flatMap((r) => (r.listing ? [r.listing.id] : [])))];
  const threads = cars.length
    ? await client
        .from('conversations')
        .select('id, listing_id, created_by')
        .eq('dealership_id', dealershipId)
        .in('listing_id', cars)
    : null;
  if (threads?.error) throw threads.error;
  return data.map((r) => ({
    id: r.id,
    status: r.status,
    proposedTimes: r.proposed_times,
    confirmedTime: r.confirmed_time,
    note: r.requester_note,
    dealerNote: r.dealer_note,
    createdAt: r.created_at,
    requester: r.requester,
    conversationId:
      threads?.data.find((t) => t.listing_id === r.listing?.id && t.created_by === r.requester?.id)
        ?.id ?? null,
    car: r.listing ? carName(r.listing) : null,
    listingId: r.listing?.id ?? null,
  }));
}

/**
 * Every dealership this person belongs to, with their role and where the dealership stands with Carza.
 * This is what decides where Dealer Login leads (see dealerDestination): it comes from the database,
 * never from anything the person picked. A business that never applied to sell cars (a service shop,
 * say) is not a dealership and is left out: see getMyBusinesses for every kind.
 */
export async function getMyDealerships(
  client: TypedClient,
  userId: string,
): Promise<DealerMembership[]> {
  const { data, error } = await client
    .from('dealership_members')
    .select('role, dealership:dealerships ( id, name, verification_status )')
    .eq('user_id', userId);
  if (error) throw error;
  return data
    .flatMap((m) =>
      m.dealership?.verification_status
        ? [
            {
              dealershipId: m.dealership.id,
              name: m.dealership.name,
              role: m.role,
              status: m.dealership.verification_status,
            },
          ]
        : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

const APPLICATION = `
  id, slug, name, phone, website, website_reviewed_at, address_line1, address_line2, city, region,
  postal_code, timezone, verification_status, created_at,
  application:dealer_applications (
    legal_name, license_state, license_number, lot_size, representative_name, representative_title,
    review_message, applicant_note, submitted_at, reviewed_at
  ),
  documents:dealer_documents ( id, kind, file_name, content_type, created_at )
` as const;

/**
 * A dealership with its application and verification documents. RLS shows the application and the
 * documents to the dealership's owner and to Carza admins only: for anyone else they come back empty.
 * Null for a business that never applied to sell cars.
 */
export async function getDealerApplication(client: TypedClient, dealershipId: string) {
  const [{ data, error }, email] = await Promise.all([
    client.from('dealerships').select(APPLICATION).eq('id', dealershipId).maybeSingle(),
    getBusinessEmail(client, dealershipId),
  ]);
  if (error) throw error;
  const dealership = asDealership(data);
  if (!dealership) return null;
  return {
    ...dealership,
    email,
    documents: [...dealership.documents].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  };
}

export type DealerApplicationView = NonNullable<Awaited<ReturnType<typeof getDealerApplication>>>;

/** Dealerships in the given states, newest first, for Carza's review queue. Admins only (RLS). */
export async function getDealershipsForReview(
  client: TypedClient,
  statuses: Enums<'verification_status'>[],
) {
  const { data, error } = await client
    .from('dealerships')
    .select(
      `id, name, city, region, timezone, verification_status, created_at, website, website_reviewed_at,
      application:dealer_applications ( legal_name, license_state, lot_size, submitted_at ),
      documents:dealer_documents ( id )`,
    )
    .in('verification_status', statuses)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;

  // Approved dealerships can change their contact details and address without asking. Each change is
  // in the audit log; this brings the recent ones to the reviewer's attention.
  const approved = data.filter((d) => d.verification_status === 'verified').map((d) => d.id);
  const changed = new Map<string, string>();
  if (approved.length) {
    const since = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
    const { data: edits, error: editsError } = await client
      .from('dealership_audit_log')
      .select('dealership_id, created_at')
      .in('dealership_id', approved)
      .eq('action', 'dealership.updated')
      .gte('created_at', since)
      .order('id', { ascending: false })
      .limit(500);
    if (editsError) throw editsError;
    for (const edit of edits)
      if (!changed.has(edit.dealership_id)) changed.set(edit.dealership_id, edit.created_at);
  }
  return data.flatMap(({ documents, ...row }) => {
    const d = asDealership(row);
    return d
      ? [
          {
            ...d,
            documentCount: documents.length,
            /** When this approved dealership last edited its own details, if within the last 30 days. */
            detailsChangedAt: changed.get(d.id) ?? null,
          },
        ]
      : [];
  });
}

export type AuditEntry = {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  detail: string | null;
  actorKind: string;
  actorName: string | null;
  internal: boolean;
  createdAt: string;
};

/**
 * A dealership's activity, newest first. RLS decides what the reader sees: staff get cars, leads,
 * and sales; the dealership's admins also get team and settings changes; Carza admins get
 * everything, including Carza's own notes. `entity` narrows it to one car or lead; `before` gives what
 * came before that entry.
 */
export async function getDealershipActivity(
  client: TypedClient,
  dealershipId: string,
  {
    limit = 50,
    entity,
    before,
  }: { limit?: number; entity?: { type: string; id: string }; before?: number } = {},
): Promise<AuditEntry[]> {
  let query = client
    .from('dealership_audit_log')
    .select(
      'id, action, entity_type, entity_id, summary, detail, actor_id, actor_kind, internal, created_at',
    )
    .eq('dealership_id', dealershipId)
    .order('id', { ascending: false })
    .limit(limit);
  if (entity) query = query.eq('entity_type', entity.type).eq('entity_id', entity.id);
  if (before) query = query.lt('id', before);
  const { data, error } = await query;
  if (error) throw error;

  const actorIds = [...new Set(data.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data: profiles, error: pErr } = await client
      .from('profiles')
      .select('id, display_name')
      .in('id', actorIds);
    if (pErr) throw pErr;
    for (const p of profiles) names.set(p.id, p.display_name);
  }
  return data.map((r) => ({
    id: r.id,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    summary: r.summary,
    detail: r.detail,
    actorKind: r.actor_kind,
    actorName: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
    internal: r.internal,
    createdAt: r.created_at,
  }));
}
