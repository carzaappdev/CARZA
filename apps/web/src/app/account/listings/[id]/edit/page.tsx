import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getMyListing } from '@carza/db';
import {
  LISTING_STATUS_LABELS,
  formatPrice,
  privateListingActions,
  vehicleTitle,
  type ListingStatus,
} from '@carza/shared';
import { PhotoManager } from '@/components/dealer/photo-manager';
import { PageHeader } from '@/components/layout/page-header';
import { MyListingActions } from '@/components/listings/my-listing-actions';
import { SellCarForm } from '@/components/listings/sell-car-form';
import { SellerNote } from '@/components/listings/seller-note';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'Your listing' };

const WHERE_IT_STANDS: Record<ListingStatus, string> = {
  draft: 'A draft: only you can see it. Add at least one photo, then put it on sale.',
  active: 'On sale in the Marketplace.',
  pending: 'On sale in the Marketplace, marked sale pending.',
  paused: 'Paused: buyers can’t see this car until you put it back on sale.',
  sold: 'Sold. This listing is kept as it was and can’t be changed.',
  removed: 'Removed. It isn’t public anymore and can’t be changed.',
};

/**
 * One of the member's own cars: where it stands and what can be done about it, its photos, and its
 * details. The listing is read as the signed-in member and must be theirs, so nobody opens another
 * member's car by changing the id.
 */
export default async function YourListingPage({
  params,
  searchParams,
}: PageProps<'/account/listings/[id]/edit'>) {
  const { id } = await params;
  const user = await requireUser(`/account/listings/${id}/edit`);
  if (!z.guid().safeParse(id).success) notFound();
  const [listing, catalog, viewer, { added }] = await Promise.all([
    getMyListing(await createClient(), id, user.id),
    getCatalog(),
    getViewer(),
    searchParams,
  ]);
  if (!listing) notFound();

  const { vehicle, place } = listing;
  const title = vehicleTitle({
    year: vehicle.year,
    make: vehicle.model.make.name,
    model: vehicle.model.name,
    trim: vehicle.trim_level,
  });
  // Putting a car on sale takes Carza's badge. A member whose badge was taken back keeps their
  // cars (paused) and can still edit, sell or remove them: they aren't offered what would be refused.
  const verified = viewer?.badge != null;
  const { edit, state } = privateListingActions(listing.status);
  const actions = {
    edit,
    state: state.filter((a) => verified || (a !== 'publish' && a !== 'resume')),
  };
  const isPublic =
    listing.status === 'active' || listing.status === 'pending' || listing.status === 'sold';

  return (
    <>
      <Link
        href="/account/listings"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 -mb-3 flex items-center gap-1 self-start rounded-md text-sm outline-none focus-visible:ring-[3px]"
      >
        <ChevronLeftIcon aria-hidden className="size-4" /> Your listings
      </Link>
      <PageHeader title={title} description={`Asking ${formatPrice(listing.price_cents)}`} />

      {added && listing.status === 'draft' ? (
        <p role="status" className="bg-success/10 text-success rounded-xl px-4 py-3 text-sm">
          Saved as a draft. Add photos, then put it on sale.
        </p>
      ) : null}

      {actions.edit ? <SellerNote verified={verified} full={false} /> : null}

      <section aria-label="Status" className="bg-card flex flex-col gap-3 rounded-2xl border p-4">
        <p className="text-sm">
          <b className="mr-2 text-xs font-semibold tracking-wide uppercase">
            {LISTING_STATUS_LABELS[listing.status]}
          </b>
          <span className="text-muted-foreground">{WHERE_IT_STANDS[listing.status]}</span>
        </p>
        {actions.state.length || isPublic ? (
          <div className="flex flex-wrap items-center gap-2">
            <MyListingActions listingId={listing.id} actions={actions.state} />
            {isPublic ? (
              <Button asChild variant="outline">
                <Link href={`/listings/${listing.id}` as Route}>View in the Marketplace</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-bold tracking-tight">Photos</h2>
        <PhotoManager
          listingId={listing.id}
          photos={listing.photos}
          title={title}
          editable={actions.edit}
        />
      </section>

      {actions.edit ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold tracking-tight">Details</h2>
          <SellCarForm
            mode="edit"
            listingId={listing.id}
            catalog={catalog}
            initial={{
              year: String(vehicle.year),
              makeId: String(vehicle.make_id),
              modelId: String(vehicle.model_id),
              trim: vehicle.trim_level ?? '',
              vin: vehicle.vin ?? '',
              mileage: String(vehicle.mileage),
              price: String(Math.round(listing.price_cents / 100)),
              postalCode: place?.postal_code ?? '',
              phone: place?.phone ?? '',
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
    </>
  );
}
