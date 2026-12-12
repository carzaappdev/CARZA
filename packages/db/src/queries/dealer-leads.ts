import type { Enums, TypedClient } from '../index';
import { getMessages, type MessageView } from './messages';
import type { PostAuthor } from './posts';

const CAR = `id, status, price_cents, stock_number,
  vehicle:vehicles!listings_vehicle_id_fkey (
    year, trim_level, model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
  )` as const;

type CarRow = {
  id: string;
  status: Enums<'listing_status'>;
  price_cents: number;
  stock_number: string | null;
  vehicle: {
    year: number;
    trim_level: string | null;
    model: { name: string; make: { name: string } };
  };
};

export type ThreadCar = {
  id: string;
  status: Enums<'listing_status'>;
  priceCents: number;
  stockNumber: string | null;
  title: string;
};

const car = (l: CarRow | null): ThreadCar | null =>
  l && {
    id: l.id,
    status: l.status,
    priceCents: l.price_cents,
    stockNumber: l.stock_number,
    title: [l.vehicle.year, l.vehicle.model.make.name, l.vehicle.model.name, l.vehicle.trim_level]
      .filter(Boolean)
      .join(' '),
  };

/**
 * One lead, for the dealership's staff: the buyer, the car they asked about, the newest messages, and
 * who is on the team (so a colleague's replies read as the dealership's). RLS returns it only to staff
 * of an approved dealership it belongs to. Null otherwise.
 */
export async function getDealerLead(client: TypedClient, conversationId: string) {
  const { data: conv, error } = await client
    .from('conversations')
    .select(
      `id, lead_status, dealership_id, created_at,
      buyer:profiles!conversations_created_by_fkey ( id, username, display_name, avatar_path, badge, official ),
      listing:listings ( ${CAR} )`,
    )
    .eq('id', conversationId)
    .not('dealership_id', 'is', null)
    // A conversation with the business's service shop is not a lead (see getServiceInquiry).
    .is('service_shop_id', null)
    .maybeSingle();
  if (error) throw error;
  if (!conv?.dealership_id) return null;

  const [team, page] = await Promise.all([
    client.from('dealership_members').select('user_id').eq('dealership_id', conv.dealership_id),
    getMessages(client, conversationId),
  ]);
  if (team.error) throw team.error;
  return {
    id: conv.id,
    status: conv.lead_status,
    dealershipId: conv.dealership_id,
    startedAt: conv.created_at,
    buyer: conv.buyer as PostAuthor | null,
    car: car(conv.listing),
    teamIds: team.data.map((m) => m.user_id),
    ...page,
  };
}

export type DealerThread = {
  conversationId: string;
  dealership: { name: string; slug: string };
  car: ThreadCar | null;
  lastMessageAt: string;
  unread: boolean;
};

/** The viewer's conversations with dealers, newest first: the buyer's side of a lead. */
export async function getDealerThreads(
  client: TypedClient,
  viewerId: string,
): Promise<DealerThread[]> {
  const { data, error } = await client
    .from('conversations')
    .select(
      `id, last_message_at,
      dealership:dealerships ( name, slug ),
      listing:listings ( ${CAR} ),
      readers:conversation_participants ( user_id, last_read_at )`,
    )
    .eq('created_by', viewerId)
    .not('dealership_id', 'is', null)
    .is('service_shop_id', null)
    .order('last_message_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data.flatMap((c) => {
    if (!c.dealership) return [];
    const readAt = c.readers.find((r) => r.user_id === viewerId)?.last_read_at;
    return [
      {
        conversationId: c.id,
        dealership: c.dealership,
        car: car(c.listing),
        lastMessageAt: c.last_message_at,
        unread: !readAt || readAt < c.last_message_at,
      },
    ];
  });
}

/** One conversation with a dealer, for the buyer who started it. Null if it isn't theirs. */
export async function getDealerThread(
  client: TypedClient,
  conversationId: string,
  viewerId: string,
): Promise<{
  id: string;
  dealership: { id: string; name: string; slug: string };
  car: ThreadCar | null;
  messages: MessageView[];
  hasOlder: boolean;
} | null> {
  const { data: conv, error } = await client
    .from('conversations')
    .select(`id, dealership:dealerships ( id, name, slug ), listing:listings ( ${CAR} )`)
    .eq('id', conversationId)
    .eq('created_by', viewerId)
    .not('dealership_id', 'is', null)
    .is('service_shop_id', null)
    .maybeSingle();
  if (error) throw error;
  if (!conv?.dealership) return null;
  const page = await getMessages(client, conversationId);
  return { id: conv.id, dealership: conv.dealership, car: car(conv.listing), ...page };
}

/** The test drives the viewer has asked for, newest first, with where and (once confirmed) when. */
export async function getMyTestDrives(client: TypedClient, viewerId: string) {
  const { data, error } = await client
    .from('test_drive_requests')
    .select(
      `id, status, proposed_times, confirmed_time, requester_note, dealer_note, created_at,
      dealership:dealerships ( name, slug, timezone, phone, address_line1, city, region ),
      listing:listings ( ${CAR} )`,
    )
    .eq('requester_id', viewerId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    status: r.status,
    proposedTimes: r.proposed_times,
    confirmedTime: r.confirmed_time,
    note: r.requester_note,
    dealerNote: r.dealer_note,
    createdAt: r.created_at,
    dealership: r.dealership,
    car: car(r.listing),
  }));
}
