import type { Enums, TypedClient } from '../index';

const EVENTS =
  `events:offer_events ( id, action, actor_side, amount_cents, note, created_at )` as const;

type EventRow = {
  id: number;
  action: string;
  actor_side: string;
  amount_cents: number | null;
  note: string | null;
  created_at: string;
};

export type OfferEvent = {
  id: number;
  action: string;
  actorSide: string;
  amountCents: number | null;
  note: string | null;
  createdAt: string;
};

type OfferRow = {
  id: string;
  listing_id: string;
  vehicle_title: string;
  status: Enums<'offer_status'>;
  amount_cents: number;
  counter_cents: number | null;
  message: string | null;
  created_at: string;
  updated_at: string;
  events: EventRow[];
};

const offer = (o: OfferRow) => ({
  id: o.id,
  listingId: o.listing_id,
  vehicleTitle: o.vehicle_title,
  status: o.status,
  amountCents: o.amount_cents,
  counterCents: o.counter_cents,
  message: o.message,
  createdAt: o.created_at,
  updatedAt: o.updated_at,
  // Oldest first: the history reads top to bottom.
  events: [...o.events]
    .sort((a, b) => a.id - b.id)
    .map((e): OfferEvent => ({
      id: e.id,
      action: e.action,
      actorSide: e.actor_side,
      amountCents: e.amount_cents,
      note: e.note,
      createdAt: e.created_at,
    })),
});

const OFFER =
  `id, listing_id, vehicle_title, status, amount_cents, counter_cents, message, created_at,
  updated_at, ${EVENTS}` as const;

/**
 * Every offer on a dealership's cars, most recently changed first, each with its history and who made
 * it. RLS returns them only to the staff of that approved dealership.
 */
export async function getDealershipOffers(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('offers')
    .select(`${OFFER}, buyer:profiles!offers_buyer_id_fkey ( display_name, username )`)
    .eq('dealership_id', dealershipId)
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.map((o) => ({ ...offer(o), buyer: o.buyer }));
}

export type DealerOffer = Awaited<ReturnType<typeof getDealershipOffers>>[number];

/** How many offers are still in play on each of a dealership's cars, and how many await an answer. */
export async function getOfferCounts(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('offers')
    .select('listing_id, status')
    .eq('dealership_id', dealershipId)
    .in('status', ['open', 'countered', 'accepted']);
  if (error) throw error;
  const live = new Map<string, number>();
  for (const o of data) live.set(o.listing_id, (live.get(o.listing_id) ?? 0) + 1);
  return { live, open: data.filter((o) => o.status === 'open').length };
}

/** The accepted offer on a car, if there is one: what the sale form starts from. */
export async function getAcceptedOffer(client: TypedClient, listingId: string) {
  const { data, error } = await client
    .from('offers')
    .select('amount_cents, buyer:profiles!offers_buyer_id_fkey ( display_name )')
    .eq('listing_id', listingId)
    .eq('status', 'accepted')
    .maybeSingle();
  if (error) throw error;
  return data && { amountCents: data.amount_cents, buyerName: data.buyer?.display_name ?? null };
}

/**
 * The viewer's own offers, most recently changed first. `listed` says whether they can still open the
 * car's page (it is hidden from buyers once paused or removed).
 */
export async function getMyOffers(client: TypedClient, viewerId: string) {
  const { data, error } = await client
    .from('offers')
    .select(
      `${OFFER},
      dealership:dealerships ( name, slug ),
      listing:listings ( status )`,
    )
    .eq('buyer_id', viewerId)
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((o) => ({
    ...offer(o),
    dealership: o.dealership,
    listed: o.listing !== null,
  }));
}

export type MyOffer = Awaited<ReturnType<typeof getMyOffers>>[number];

/** The viewer's offer in play on one car, if they have one. */
export async function getMyOfferOnListing(
  client: TypedClient,
  viewerId: string,
  listingId: string,
) {
  const { data, error } = await client
    .from('offers')
    .select('id, status, amount_cents, counter_cents')
    .eq('buyer_id', viewerId)
    .eq('listing_id', listingId)
    .in('status', ['open', 'countered', 'accepted'])
    .maybeSingle();
  if (error) throw error;
  return (
    data && {
      id: data.id,
      status: data.status,
      amountCents: data.amount_cents,
      counterCents: data.counter_cents,
    }
  );
}
