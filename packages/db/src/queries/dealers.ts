import type { Enums, TypedClient } from '../index';
import type { ListingSummary } from './listings';

const DEALERSHIP_FIELDS =
  'id, slug, name, description, phone, email, website, address_line1, address_line2, city, region, postal_code, verification_status' as const;

/** A dealership's public profile. RLS shows verified dealerships to everyone, others to their members. */
export async function getDealershipBySlug(client: TypedClient, slug: string) {
  const { data, error } = await client
    .from('dealerships')
    .select(DEALERSHIP_FIELDS)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** A dealership's own record, for its members (RLS decides). */
export async function getDealership(client: TypedClient, id: string) {
  const { data, error } = await client
    .from('dealerships')
    .select(DEALERSHIP_FIELDS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * A dealership's cars, newest first. `activeOnly` is the public view; without it members also get
 * drafts, pending and sold cars (RLS hides those from everyone else).
 */
export async function getDealershipListings(
  client: TypedClient,
  dealershipId: string,
  { activeOnly }: { activeOnly: boolean },
): Promise<(ListingSummary & { stock_number: string | null })[]> {
  let query = client
    .from('listings')
    .select(
      `id, status, condition, price_cents, city, region, published_at, created_at, stock_number,
      vehicle:vehicles!listings_vehicle_id_fkey (
        year, trim_level, mileage,
        model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
      ),
      photos:listing_photos ( storage_path, position ),
      dealership:dealerships!listings_seller_dealership_id_fkey ( name )`,
    )
    .eq('seller_dealership_id', dealershipId)
    .neq('status', 'removed')
    .order('created_at', { ascending: false })
    .limit(200);
  if (activeOnly) query = query.eq('status', 'active');
  const { data, error } = await query;
  if (error) throw error;
  return data.map((l) => {
    const cover = [...l.photos].sort((a, b) => a.position - b.position)[0];
    return {
      listing_id: l.id,
      status: l.status,
      stock_number: l.stock_number,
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
      photo_path: cover?.storage_path ?? null,
      seller_type: 'dealer',
      seller_name: l.dealership?.name ?? '',
      distance_m: null,
    };
  });
}

export type DealerTeamMember = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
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
      'role, created_at, member:profiles!dealership_members_user_id_fkey ( id, username, display_name, avatar_path )',
    )
    .eq('dealership_id', dealershipId)
    .order('created_at');
  if (error) throw error;
  return data.flatMap((m) =>
    m.member ? [{ ...m.member, role: m.role, since: m.created_at }] : [],
  );
}

const CAR = `listing:listings ( id, vehicle:vehicles!listings_vehicle_id_fkey (
  year, model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) ) ) )` as const;

const carName = (l: {
  vehicle: { year: number; model: { name: string; make: { name: string } } };
}) => `${l.vehicle.year} ${l.vehicle.model.make.name} ${l.vehicle.model.name}`;

/** Buyer conversations with a dealership, most recent first. `unread` compares with the team's last read. */
export async function getDealershipLeads(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('conversations')
    .select(
      `id, last_message_at, dealership_last_read_at,
      buyer:profiles!conversations_created_by_fkey ( username, display_name, avatar_path ), ${CAR}`,
    )
    .eq('dealership_id', dealershipId)
    .order('last_message_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((c) => ({
    id: c.id,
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
      `id, status, proposed_times, confirmed_time, requester_note, created_at,
      requester:profiles!test_drive_requests_requester_id_fkey ( username, display_name ), ${CAR}`,
    )
    .eq('dealership_id', dealershipId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    status: r.status,
    proposedTimes: r.proposed_times,
    confirmedTime: r.confirmed_time,
    note: r.requester_note,
    createdAt: r.created_at,
    requester: r.requester,
    car: r.listing ? carName(r.listing) : null,
    listingId: r.listing?.id ?? null,
  }));
}
