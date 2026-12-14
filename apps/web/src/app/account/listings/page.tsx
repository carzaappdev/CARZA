import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { CarFrontIcon } from 'lucide-react';
import { getMyListings } from '@carza/db';
import {
  LIMITS,
  LISTING_STATUS_LABELS,
  countsAsListed,
  formatMileage,
  formatPrice,
  vehicleTitle,
} from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { ListingPhoto } from '@/components/listings/listing-photo';
import { SellerNote } from '@/components/listings/seller-note';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'Your listings' };

/**
 * The cars a member is selling or has sold (Mahdy, 2026-12-14). Each opens its own page, where its
 * photos, details and state are. Selling is for members with Carza's badge, five cars at a time: the
 * page says so where it applies, and the database decides.
 */
export default async function YourListingsPage() {
  const user = await requireUser('/account/listings');
  const [viewer, listings] = await Promise.all([
    getViewer(),
    getMyListings(await createClient(), user.id),
  ]);
  const verified = viewer?.badge != null;
  const full = listings.filter((l) => countsAsListed(l.status)).length >= LIMITS.privateListingsMax;
  const sell =
    verified && !full ? (
      <Button asChild>
        <Link href="/account/listings/new">Sell your car</Link>
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title="Your listings"
        description="Cars you’re selling on Carza."
        action={listings.length ? sell : null}
      />
      <SellerNote verified={verified} full={full} />
      {listings.length ? (
        <ul className="flex flex-col gap-3">
          {listings.map((listing) => {
            const { vehicle } = listing;
            const title = vehicleTitle({
              year: vehicle.year,
              make: vehicle.model.make.name,
              model: vehicle.model.name,
              trim: vehicle.trim_level,
            });
            return (
              <li key={listing.id}>
                <Link
                  href={`/account/listings/${listing.id}/edit` as Route}
                  className="bg-card hover:bg-accent/40 focus-visible:ring-ring/50 flex gap-3 overflow-hidden rounded-2xl border outline-none focus-visible:ring-[3px]"
                >
                  <span className="bg-muted relative aspect-[4/3] w-32 shrink-0 sm:w-40">
                    <ListingPhoto path={listing.photos[0]?.storage_path} alt="" sizes="160px" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-3 pr-3">
                    <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                      {LISTING_STATUS_LABELS[listing.status]}
                    </span>
                    <span className="truncate font-semibold">{title}</span>
                    <span className="text-muted-foreground text-sm">
                      {formatPrice(listing.price_cents)} · {formatMileage(vehicle.mileage)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : verified ? (
        <EmptyState
          Icon={CarFrontIcon}
          title="No listings yet"
          body="Add your car, its photos and a price, and it goes in the Marketplace next to dealers’ cars."
          action={sell}
        />
      ) : null}
    </>
  );
}
