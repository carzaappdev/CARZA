import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getDealerListing, getDealershipActivity } from '@carza/db';
import { SALE_SOURCE_LABELS, formatPrice, listingActions, vehicleTitle } from '@carza/shared';
import { ListingStateButton } from '@/components/dealer/inventory-list';
import { PhotoManager } from '@/components/dealer/photo-manager';
import {
  ActivityFeed,
  DealerHeader,
  MetricPanel,
  SectionTitle,
  StatusBadge,
  backTo,
  dealerButton,
  formatDay,
} from '@/components/dealer/ui';
import { VehicleForm } from '@/components/dealer/vehicle-form';
import { requireDealerMember } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Edit Vehicle' };

/**
 * One car: its state and what can be done about it, its photos, its details, and its history.
 * The listing is read as the signed-in user and must belong to the dealership in the address, so one
 * dealership's staff can't open another's car by changing an id.
 */
export default async function EditVehiclePage({
  params,
  searchParams,
}: {
  params: Promise<{ dealershipId: string; listingId: string }>;
  searchParams: Promise<{ added?: string | string[] }>;
}) {
  const { dealershipId, listingId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  if (!z.guid().safeParse(listingId).success) notFound();
  const supabase = await createClient();
  const listing = await getDealerListing(supabase, listingId);
  if (!listing || listing.seller_dealership_id !== dealership.id) notFound();

  const [{ makes, models }, history, { added }] = await Promise.all([
    getCatalog(),
    getDealershipActivity(supabase, dealership.id, {
      limit: 30,
      entity: { type: 'listing', id: listing.id },
    }),
    searchParams,
  ]);
  const { vehicle } = listing;
  const title = vehicleTitle({
    year: vehicle.year,
    make: vehicle.model.make.name,
    model: vehicle.model.name,
    trim: vehicle.trim_level,
  });
  const actions = listingActions(listing.status);
  const inventory = `/dealer/${dealership.id}/inventory` as Route;
  const here = `${inventory}/${listing.id}` as Route;
  const isPublic =
    listing.status === 'active' || listing.status === 'pending' || listing.status === 'sold';

  return (
    <>
      <DealerHeader
        title={actions.edit ? 'Edit Vehicle' : 'Vehicle'}
        dealership={dealership}
        role={role}
        back={backTo.inventory(dealership.id)}
      />

      {added ? (
        <p role="status" className="bg-success/10 text-success rounded-xl px-4 py-3 text-sm">
          {listing.status === 'draft'
            ? 'Saved as a draft. Add photos, then publish it.'
            : 'Added to your inventory. Now add its photos.'}
        </p>
      ) : null}

      <MetricPanel className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <b className="block text-base break-words">{title}</b>
            <span className="text-muted-foreground text-xs">
              {listing.stock_number ? `Stock ${listing.stock_number} · ` : ''}Asking{' '}
              {formatPrice(listing.price_cents)}
            </span>
          </div>
          <StatusBadge status={listing.status} />
        </div>
        {listing.sale ? (
          <p className="text-sm">
            {SALE_SOURCE_LABELS[listing.sale.source]} · {formatPrice(listing.sale.amount_cents)} ·{' '}
            {formatDay(listing.sale.sold_at, dealership.timezone)}
            {listing.sale.note ? (
              <span className="text-muted-foreground block text-xs">{listing.sale.note}</span>
            ) : null}
          </p>
        ) : null}
        {listing.status === 'paused' ? (
          <p className="text-muted-foreground text-sm">
            Paused: buyers can’t see this car until you reactivate it.
          </p>
        ) : null}
        {listing.status === 'removed' ? (
          <p className="text-muted-foreground text-sm">
            This listing was removed and can’t be changed.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          {actions.state.map((action) => (
            <ListingStateButton
              key={action}
              listingId={listing.id}
              action={action}
              title={title}
              leaveTo={inventory}
            />
          ))}
          {actions.recordSale ? (
            <Link href={`${here}/sale` as Route} className={dealerButton('dark')}>
              Record Sale
            </Link>
          ) : null}
          {isPublic ? (
            <Link href={`/listings/${listing.id}` as Route} className={dealerButton('outline')}>
              View on Marketplace
            </Link>
          ) : null}
          {role === 'staff'
            ? null
            : actions.admin.map((action) => (
                <ListingStateButton
                  key={action}
                  listingId={listing.id}
                  action={action}
                  title={title}
                  leaveTo={inventory}
                />
              ))}
        </div>
      </MetricPanel>

      <section className="flex flex-col gap-3">
        <SectionTitle title="Photos" />
        <PhotoManager
          listingId={listing.id}
          photos={listing.photos}
          title={title}
          editable={actions.edit}
        />
      </section>

      {actions.edit ? (
        <section className="flex flex-col gap-3">
          <SectionTitle title="Details" />
          <VehicleForm
            mode="edit"
            dealershipId={dealership.id}
            listingId={listing.id}
            catalog={{ makes, models }}
            initial={{
              year: String(vehicle.year),
              makeId: String(vehicle.make_id),
              modelId: String(vehicle.model_id),
              trim: vehicle.trim_level ?? '',
              stockNumber: listing.stock_number ?? '',
              vin: vehicle.vin ?? '',
              mileage: String(vehicle.mileage),
              price: String(Math.round(listing.price_cents / 100)),
              condition: listing.condition,
              bodyStyle: vehicle.body_style ?? '',
              drivetrain: vehicle.drivetrain ?? '',
              transmission: vehicle.transmission ?? '',
              fuelType: vehicle.fuel_type ?? '',
              exteriorColor: vehicle.exterior_color ?? '',
              interiorColor: vehicle.interior_color ?? '',
              description: listing.description ?? '',
            }}
          />
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <SectionTitle title="History" />
        <ActivityFeed
          entries={history}
          empty="Nothing recorded for this car yet."
          timeZone={dealership.timezone}
        />
      </section>
    </>
  );
}
