import type { Metadata, Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getAcceptedOffer, getDealerListing } from '@carza/db';
import { formatPrice, listingActions, vehicleTitle } from '@carza/shared';
import { SaleForm } from '@/components/dealer/sale-form';
import { DealerHeader, MetricPanel, backTo } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Record Sale' };

/** Record Sale for one of this dealership's listed cars. A car that already sold has no sale form. */
export default async function RecordSalePage({
  params,
}: {
  params: Promise<{ dealershipId: string; listingId: string }>;
}) {
  const { dealershipId, listingId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  if (!z.guid().safeParse(listingId).success) notFound();
  const supabase = await createClient();
  const listing = await getDealerListing(supabase, listingId);
  if (!listing || listing.seller_dealership_id !== dealership.id) notFound();
  if (!listingActions(listing.status).recordSale)
    redirect(`/dealer/${dealership.id}/inventory/${listing.id}` as Route);
  const accepted = await getAcceptedOffer(supabase, listing.id);

  const { vehicle } = listing;
  // "Today" where the dealership is, so the latest sale date offered is their today, not UTC's.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: dealership.timezone }).format(
    new Date(),
  );
  return (
    <>
      <DealerHeader
        title="Record Sale"
        dealership={dealership}
        role={role}
        back={backTo.inventory(dealership.id)}
      />
      <MetricPanel className="max-w-xl">
        <b className="block break-words">
          {vehicleTitle({
            year: vehicle.year,
            make: vehicle.model.make.name,
            model: vehicle.model.name,
            trim: vehicle.trim_level,
          })}
        </b>
        <span className="text-muted-foreground text-xs">
          {listing.stock_number ? `Stock ${listing.stock_number} · ` : ''}Asking{' '}
          {formatPrice(listing.price_cents)}
        </span>
        {accepted ? (
          <span className="mt-1.5 block text-xs">
            Accepted offer: {formatPrice(accepted.amountCents)}
            {accepted.buyerName ? ` from ${accepted.buyerName}` : ''}
          </span>
        ) : null}
      </MetricPanel>
      <SaleForm
        dealershipId={dealership.id}
        listingId={listing.id}
        defaultDollars={Math.round((accepted?.amountCents ?? listing.price_cents) / 100)}
        today={today}
      />
    </>
  );
}
