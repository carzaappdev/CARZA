import type { Enums, TypedClient } from '../index';
import { allRows } from './all-rows';

export type InventoryCar = {
  id: string;
  status: Enums<'listing_status'>;
  priceCents: number;
  stockNumber: string | null;
  year: number;
  make: string;
  model: string;
  trim: string | null;
  mileage: number;
  coverPath: string | null;
  /** Signed-in members who looked at the car, once each per day. */
  views: number;
  sale: { source: Enums<'sale_source'>; amountCents: number } | null;
};

/**
 * Every car a dealership has (not just the ones on sale, but not the ones it deleted), newest first,
 * with its cover photo, view count and, for sold cars, the sale. RLS returns these to the dealership's
 * own staff only, and dealer_listing_views() refuses anyone else.
 */
export async function getDealerInventory(
  client: TypedClient,
  dealershipId: string,
): Promise<InventoryCar[]> {
  const [listings, views] = await Promise.all([
    allRows((from, to) =>
      client
        .from('listings')
        .select(
          `id, status, price_cents, stock_number,
          vehicle:vehicles!listings_vehicle_id_fkey (
            year, trim_level, mileage,
            model:vehicle_models!vehicles_model_fk ( name, make:vehicle_makes ( name ) )
          ),
          photos:listing_photos ( storage_path ),
          sale:listing_sales ( source, amount_cents )`,
          { count: 'exact' },
        )
        .eq('seller_dealership_id', dealershipId)
        .neq('status', 'removed')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
        // The cover alone: a car can have 30 photos.
        .order('position', { referencedTable: 'photos' })
        .limit(1, { referencedTable: 'photos' }),
    ),
    allRows((from, to) =>
      client
        .rpc('dealer_listing_views', { p_dealership_id: dealershipId }, { count: 'exact' })
        .order('listing_id')
        .range(from, to),
    ),
  ]);
  const viewsById = new Map(views.map((v) => [v.listing_id, v.views]));
  return listings.map((l) => ({
    id: l.id,
    status: l.status,
    priceCents: l.price_cents,
    stockNumber: l.stock_number,
    year: l.vehicle.year,
    make: l.vehicle.model.make.name,
    model: l.vehicle.model.name,
    trim: l.vehicle.trim_level,
    mileage: l.vehicle.mileage,
    coverPath: l.photos[0]?.storage_path ?? null,
    views: viewsById.get(l.id) ?? 0,
    sale: l.sale && { source: l.sale.source, amountCents: l.sale.amount_cents },
  }));
}

/** The stock numbers of a dealership's cars: the ones an imported list leaves alone. For its staff. */
export async function getDealerStockNumbers(client: TypedClient, dealershipId: string) {
  const cars = await allRows((from, to) =>
    client
      .from('listings')
      .select('stock_number', { count: 'exact' })
      .eq('seller_dealership_id', dealershipId)
      .neq('status', 'removed')
      .order('id')
      .range(from, to),
  );
  return cars.flatMap((car) => car.stock_number ?? []);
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

/**
 * Every car a dealership has listed with what buyers did with it: views (all time and the last 30
 * days), inquiries and test drive requests, as counted by dealer_listing_stats(), and its sale
 * if it sold. For the dealership's own staff; the function refuses anyone else.
 */
export async function getDealerPerformance(client: TypedClient, dealershipId: string) {
  const [cars, stats] = await Promise.all([
    getDealerInventory(client, dealershipId),
    allRows((from, to) =>
      client
        .rpc('dealer_listing_stats', { p_dealership_id: dealershipId }, { count: 'exact' })
        .order('listing_id')
        .range(from, to),
    ),
  ]);
  const byId = new Map(stats.map((row) => [row.listing_id, row]));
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
      sale: car.sale,
    };
  });
}
