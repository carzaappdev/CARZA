import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { HandCoinsIcon } from 'lucide-react';
import { getMyOffers } from '@carza/db';
import { formatPrice, offerBuyerActions, offerStanding } from '@carza/shared';
import { MyOfferActions } from '@/components/account/offer-actions';
import { OfferHistory } from '@/components/dealer/offer-card';
import { OfferBadge } from '@/components/dealer/ui';
import { EmptyState } from '@/components/feedback/empty-state';
import { SEARCH_HREF } from '@/components/layout/nav';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Offers' };

/**
 * The offers this member has made on dealers' cars: where each stands, everything said so far, and
 * what they can still do. An accepted offer is an agreed price, and the page says so; it is never
 * shown as a purchase.
 */
export default async function OffersPage() {
  const user = await requireUser('/account/offers');
  const offers = await getMyOffers(await createClient(), user.id);
  return (
    <>
      <PageHeader title="Offers" description="Offers you’ve made on dealers’ cars." />
      {offers.length ? (
        <ul className="flex flex-col gap-3">
          {offers.map((offer) => (
            <li key={offer.id} className="bg-card flex flex-col gap-2.5 rounded-2xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {offer.listed ? (
                    <Link
                      href={`/listings/${offer.listingId}` as Route}
                      className="block font-semibold break-words underline-offset-4 hover:underline"
                    >
                      {offer.vehicleTitle}
                    </Link>
                  ) : (
                    <span className="block font-semibold break-words">{offer.vehicleTitle}</span>
                  )}
                  <span className="text-muted-foreground block text-sm">
                    {offer.dealership?.name ?? 'Dealer'}
                  </span>
                </div>
                <OfferBadge status={offer.status} counterCents={offer.counterCents} />
              </div>
              <div>
                <p className="font-display text-2xl leading-tight font-bold tracking-tight tabular-nums">
                  {formatPrice(offer.amountCents)}
                </p>
                <p className="mt-1 text-sm">{offerStanding(offer, 'buyer')}</p>
              </div>
              <OfferHistory events={offer.events} timeZone={offer.dealership?.timezone ?? 'UTC'} />
              <MyOfferActions
                offerId={offer.id}
                can={offerBuyerActions(offer.status)}
                counter={offer.counterCents === null ? null : formatPrice(offer.counterCents)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          Icon={HandCoinsIcon}
          title="No offers yet"
          body="Make an offer from any dealer listing."
          action={
            <Button asChild>
              <Link href={SEARCH_HREF}>Browse cars</Link>
            </Button>
          }
        />
      )}
    </>
  );
}
