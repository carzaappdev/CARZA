import type { Enums, TypedClient } from '../index';

export type InventoryCar = {
  id: string;
  status: Enums<'listing_status'>;
  priceCents: number;
  stockNumber: string | null;
  createdAt: string;
  year: number;
  make: string;
  model: string;
  trim: string | null;
  mileage: number;
  coverPath: string | null;
  photoCount: number;
  /** Signed-in members who looked at the car, once each per day. */
  views: number;
  sale: { source: Enums<'sale_source'>; amountCents: number; soldAt: string } | null;
};

/**
 * Every car a dealership has listed (not just the ones on sale), newest first, with its cover photo,
 * view count and, for sold cars, the sale. RLS returns these to the dealership's own staff only, and
 * dealer_listing_views() refuses anyone else.
 */
export async function getDealerInventory(
  client: TypedClient,
  dealershipId: string,
): Promise<InventoryCar[]> {
  const [listings, views] = await Promise.all([
    client
      .from('listings')
      .select(
        `id, status, price_cents, stock_number, created_at,
        vehicle:vehicles!listings_vehicle_id_fkey (
          year, trim_level, mileage,
          model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
        ),
        photos:listing_photos ( storage_path, position ),
        sale:listing_sales ( source, amount_cents, sold_at )`,
      )
      .eq('seller_dealership_id', dealershipId)
      .order('created_at', { ascending: false })
      .limit(500),
    client.rpc('dealer_listing_views', { p_dealership_id: dealershipId }),
  ]);
  if (listings.error) throw listings.error;
  if (views.error) throw views.error;
  const viewsById = new Map(views.data.map((v) => [v.listing_id, v.views]));
  return listings.data.map((l) => ({
    id: l.id,
    status: l.status,
    priceCents: l.price_cents,
    stockNumber: l.stock_number,
    createdAt: l.created_at,
    year: l.vehicle.year,
    make: l.vehicle.model.make.name,
    model: l.vehicle.model.name,
    trim: l.vehicle.trim_level,
    mileage: l.vehicle.mileage,
    coverPath: [...l.photos].sort((a, b) => a.position - b.position)[0]?.storage_path ?? null,
    photoCount: l.photos.length,
    views: viewsById.get(l.id) ?? 0,
    sale: l.sale
      ? { source: l.sale.source, amountCents: l.sale.amount_cents, soldAt: l.sale.sold_at }
      : null,
  }));
}

/**
 * One of a dealership's cars with everything its edit screen needs. RLS decides: staff of the
 * dealership get it whatever its state; nobody else gets a draft or a paused car. Null if hidden.
 */
export async function getDealerListing(client: TypedClient, listingId: string) {
  const { data, error } = await client
    .from('listings')
    .select(
      `id, status, condition, price_cents, description, stock_number, seller_dealership_id, created_at,
      published_at,
      vehicle:vehicles!listings_vehicle_id_fkey (
        year, make_id, model_id, trim_level, mileage, vin, body_style, drivetrain, transmission,
        fuel_type, exterior_color, interior_color,
        model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
      ),
      photos:listing_photos ( id, storage_path, position ),
      sale:listing_sales ( source, amount_cents, sold_at, note )`,
    )
    .eq('id', listingId)
    .not('seller_dealership_id', 'is', null)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { ...data, photos: [...data.photos].sort((a, b) => a.position - b.position) };
}

export type DealerListingDetail = NonNullable<Awaited<ReturnType<typeof getDealerListing>>>;

/**
 * Every car a dealership has listed with what buyers did with it: views (all time and the last 30
 * days), inquiries, test drive requests and offers, as counted by dealer_listing_stats(), and its sale
 * if it sold. For the dealership's own staff; the function refuses anyone else.
 */
export async function getDealerPerformance(client: TypedClient, dealershipId: string) {
  const [cars, stats] = await Promise.all([
    getDealerInventory(client, dealershipId),
    client.rpc('dealer_listing_stats', { p_dealership_id: dealershipId }),
  ]);
  if (stats.error) throw stats.error;
  const byId = new Map(stats.data.map((row) => [row.listing_id, row]));
  return cars.map((car) => {
    const row = byId.get(car.id);
    return {
      id: car.id,
      title: [car.year, car.make, car.model, car.trim].filter(Boolean).join(' '),
      stockNumber: car.stockNumber,
      status: car.status,
      views: row?.views ?? 0,
      views30d: row?.views_30d ?? 0,
      leads: row?.leads ?? 0,
      testDrives: row?.test_drives ?? 0,
      offers: row?.offers ?? 0,
      sale: car.sale && { source: car.sale.source, amountCents: car.sale.amountCents },
    };
  });
}
