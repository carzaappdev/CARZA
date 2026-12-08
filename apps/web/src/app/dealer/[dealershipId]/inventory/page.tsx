import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { CarFrontIcon } from 'lucide-react';
import { getDealershipListings } from '@carza/db';
import { formatMileage, formatPrice, vehicleTitle } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Inventory' };

const STATUS_LABEL = {
  draft: 'Draft',
  active: 'For sale',
  paused: 'Paused',
  pending: 'Sale pending',
  sold: 'Sold',
  removed: 'Removed',
};

/** Every car this dealership has listed, whatever its status. Adding and editing cars isn't built yet. */
export default async function InventoryPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership } = await requireDealerMember(dealershipId);
  const listings = await getDealershipListings(await createClient(), dealership.id, {
    activeOnly: false,
  });
  return (
    <>
      <PageHeader
        title="Inventory"
        description={
          listings.length
            ? `${listings.length} ${listings.length === 1 ? 'car' : 'cars'} on your lot.`
            : 'Every car on your lot.'
        }
      />
      {listings.length ? (
        <ul className="divide-y rounded-2xl border">
          {listings.map((l) => (
            <li key={l.listing_id}>
              <Link
                href={`/listings/${l.listing_id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {vehicleTitle({ year: l.year, make: l.make_name, model: l.model_name })}
                    {l.trim_level ? ` ${l.trim_level}` : ''}
                  </span>
                  <span className="text-muted-foreground block truncate text-sm">
                    {formatPrice(l.price_cents)} · {formatMileage(l.mileage)}
                    {l.stock_number ? ` · Stock #${l.stock_number}` : ''}
                  </span>
                </span>
                <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                  {l.status ? STATUS_LABEL[l.status] : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          Icon={CarFrontIcon}
          title="No inventory yet"
          body="Cars listed for this dealership will show up here. Adding cars from this screen isn’t available yet."
        />
      )}
    </>
  );
}
