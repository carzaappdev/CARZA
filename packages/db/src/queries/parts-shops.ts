import { isPartLink, isSameSite, type PartCategory } from '@carza/shared';
import type { Enums, TypedClient } from '../index';
import type { CatalogPart } from './garage';
import { getBusinessEmail } from './dealers';

// Parts businesses: their shop pages, and their own prices on Carza's catalog. A price is the
// seller's, and its link goes to the seller's own website. (What Carza sells itself has Carza's price
// on the part: see getCarzaParts.)

const PAGE = `dealership_id, slug, name, description, categories, phone, website, city, region,
  postal_code, logo_path, cover_path, status, paused` as const;

/**
 * A parts business's shop page by its slug. RLS returns a listed shop (approved, not paused) to
 * everyone, and any other only to its own team and to Carza: `status` and `paused` say which this is.
 */
export async function getPartsShopBySlug(client: TypedClient, slug: string) {
  const { data, error } = await client
    .from('parts_shops')
    .select(PAGE)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** A business's own parts shop, for its team. Null if it has none, or it isn't theirs (RLS). */
export async function getPartsShop(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('parts_shops')
    .select(PAGE)
    .eq('dealership_id', dealershipId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

const APPLICATION = `
  id, name, phone, website, website_reviewed_at, address_line1, address_line2, city, region,
  postal_code, timezone, verification_status, created_at,
  shop:parts_shops (
    slug, name, description, categories, phone, website, city, region, postal_code, status, paused,
    created_at
  ),
  applications:shop_applications (
    kind, legal_name, registration_state, registration_number, representative_name,
    representative_title, review_message, applicant_note, submitted_at, reviewed_at, approved_at
  ),
  other:service_shops ( status )
` as const;

/**
 * A business with its parts shop and the application behind it. RLS shows the business's own row to
 * its members and Carza, the shop to its team and Carza (and to everyone once it is listed), and the
 * application to the business's owner and Carza only: for anyone else it comes back empty. `other` is
 * where its service shop stands, if it has one (see getServiceApplication). `shop.website` is the
 * business's website as Carza reviewed it for this shop, which is what its prices are matched to:
 * null until the parts shop's own review has covered the website as it stands.
 */
export async function getPartsApplication(client: TypedClient, dealershipId: string) {
  const [{ data, error }, email] = await Promise.all([
    client
      .from('dealerships')
      .select(APPLICATION)
      .eq('id', dealershipId)
      .eq('applications.kind', 'parts')
      .maybeSingle(),
    getBusinessEmail(client, dealershipId),
  ]);
  if (error) throw error;
  if (!data?.shop) return null;
  const { applications, shop, ...business } = data;
  return { ...business, email, shop, application: applications[0] ?? null };
}

export type PartsApplicationView = NonNullable<Awaited<ReturnType<typeof getPartsApplication>>>;

/** Parts shops in the given states, newest first, for Carza's review queue. Admins only (RLS). */
export async function getPartsShopsForReview(
  client: TypedClient,
  statuses: Enums<'verification_status'>[],
) {
  const { data, error } = await client
    .from('parts_shops')
    .select(
      `dealership_id, name, city, region, status, paused, categories, website, created_at,
      business:dealerships ( timezone, website,
        applications:shop_applications ( kind, legal_name, registration_state, submitted_at ) )`,
    )
    .in('status', statuses)
    .eq('business.applications.kind', 'parts')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.map(({ business, ...shop }) => ({
    ...shop,
    // A parts shop keeps no clock of its own: dates are shown on its business's.
    timezone: business?.timezone ?? 'America/Chicago',
    application: business?.applications[0] ?? null,
    /**
     * The business has a website Carza hasn't reviewed for this shop (it changed, say): an approved
     * shop's prices are hidden until Carza looks, from the shop's own review.
     */
    websiteChanged: Boolean(business?.website && !shop.website),
  }));
}

// ---------------------------------------------------------------------------
// Prices
// ---------------------------------------------------------------------------

/** For one catalog part: the lowest price a listed shop asks, and how many shops sell it. */
export type PartPrice = { fromCents: number; sellers: number };

/**
 * The prices members can see, by part (see public.part_offer_summary). A part nobody sells isn't in
 * the map. A shop's own team gets what everyone gets here, never its hidden prices.
 */
export async function getPartPrices(client: TypedClient): Promise<Map<number, PartPrice>> {
  const { data, error } = await client.rpc('part_offer_summary');
  if (error) throw error;
  return new Map(data.map((p) => [p.part_id, { fromCents: p.from_cents, sellers: p.sellers }]));
}

/**
 * One catalog part by its slug, with what only a part Carza sells itself has: Carza's price for it
 * and Carza's own picture of it. The catalog is public.
 */
export async function getPartBySlug(
  client: TypedClient,
  slug: string,
): Promise<(CatalogPart & { carzaPriceCents: number | null; photo: string | null }) | null> {
  const { data, error } = await client
    .from('parts')
    .select('id, slug, category, brand, name, blurb, carza_price_cents, photo')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { carza_price_cents: carzaPriceCents, ...part } = data;
  return { ...part, carzaPriceCents };
}

const SELLER = 'dealership_id, name, slug, city, region, logo_path, website, status, paused';
/** A price's photos (the seller's own, up to 4), embedded in the price they belong to. */
const PHOTOS = 'photos:part_offer_photos ( id, storage_path, position )';

type Offer = { price_cents: number; url: string };
type Shop = { website: string | null };
type PhotoRow = { id: number; storage_path: string; position: number };

/** One photo a parts business added to a part it has priced: a file in `part-photos`. */
export type SellerPhoto = { id: number; path: string };

/** In the seller's order: the first is the one shown where there is room for one. */
const inOrder = (photos: PhotoRow[]): SellerPhoto[] =>
  [...photos]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((p) => ({ id: p.id, path: p.storage_path }));

/**
 * What the public may see of prices: RLS already hides the rest from members, but a shop's own team
 * and Carza can read their hidden prices too, so every public view asks for the public conditions
 * itself. These are the two the query can't: the shop's website has been reviewed (it is only copied
 * to the shop then), and the link is on it (the rule of private.same_site). A link the app would not
 * render (isPartLink; the database's own check on part_offers.url is the same) is not a price either.
 */
const onReviewedSite = <T extends Offer & { shop: Shop }>(offer: T) =>
  isPartLink(offer.url) && isSameSite(offer.url, offer.shop.website);

export type PartSeller = {
  priceCents: number;
  /** The part's page on the seller's own website: where a member buys it. */
  url: string;
  shop: { id: string; name: string; slug: string; city: string; region: string };
  /** The seller's own photos of the part, in the seller's order. */
  photos: SellerPhoto[];
};

/** The listed shops selling one catalog part, cheapest first, each with its photos of the part. */
export async function getPartSellers(client: TypedClient, partId: number): Promise<PartSeller[]> {
  const { data, error } = await client
    .from('part_offers')
    .select(`price_cents, url, ${PHOTOS}, shop:parts_shops!inner ( ${SELLER} )`)
    .eq('part_id', partId)
    .eq('shop.status', 'verified')
    .is('shop.paused', false)
    .order('price_cents')
    .order('id')
    .limit(50);
  if (error) throw error;
  return data.filter(onReviewedSite).map((o) => ({
    priceCents: o.price_cents,
    url: o.url,
    shop: {
      id: o.shop.dealership_id,
      name: o.shop.name,
      slug: o.shop.slug,
      city: o.shop.city,
      region: o.shop.region,
    },
    photos: inOrder(o.photos),
  }));
}

export type ShopPrice = {
  part: { id: number; slug: string; category: PartCategory; brand: string; name: string };
  priceCents: number;
  url: string;
  updatedAt: string;
  /** The shop's own photos of the part, in the shop's order. */
  photos: SellerPhoto[];
};

const PRICE = `price_cents, url, updated_at, ${PHOTOS}, part:parts!inner ( id, slug, category, brand, name, rank )`;

type PriceRow = Offer & {
  updated_at: string;
  photos: PhotoRow[];
  part: {
    id: number;
    slug: string;
    category: PartCategory;
    brand: string;
    name: string;
    rank: number;
  };
};

const toShopPrices = (rows: PriceRow[]): ShopPrice[] =>
  rows
    // The catalog's own order: best ranked first, as the store's shelves are.
    .sort((a, b) => b.part.rank - a.part.rank || a.part.id - b.part.id)
    .map(({ part: { rank: _rank, ...part }, ...o }) => ({
      part,
      priceCents: o.price_cents,
      url: o.url,
      updatedAt: o.updated_at,
      photos: inOrder(o.photos),
    }));

/**
 * A listed shop's prices as members see them on its page. Empty for a shop that isn't listed, or whose
 * website Carza hasn't reviewed, whoever asks.
 */
export async function getShopPrices(
  client: TypedClient,
  dealershipId: string,
): Promise<ShopPrice[]> {
  const { data, error } = await client
    .from('part_offers')
    .select(`${PRICE}, shop:parts_shops!inner ( website, status, paused )`)
    .eq('dealership_id', dealershipId)
    .eq('shop.status', 'verified')
    .is('shop.paused', false)
    .limit(500);
  if (error) throw error;
  return toShopPrices(data.filter(onReviewedSite));
}

/**
 * Every price a shop has set, for its own team to manage: the ones members can't see right now too
 * (a paused shop's, or links that aren't on the website Carza has reviewed). RLS returns them to the
 * shop's team and Carza only.
 */
export async function getOwnShopPrices(
  client: TypedClient,
  dealershipId: string,
): Promise<ShopPrice[]> {
  const { data, error } = await client
    .from('part_offers')
    .select(PRICE)
    .eq('dealership_id', dealershipId)
    .limit(500);
  if (error) throw error;
  return toShopPrices(data);
}
