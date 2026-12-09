import type { Route } from 'next';
import Link from 'next/link';
import type { DealerOffer, OfferEvent } from '@carza/db';
import { describeOfferEvent, formatPrice, offerDealerActions, offerStanding } from '@carza/shared';
import { OfferActions } from './offer-actions';
import { OfferBadge, formatDay } from './ui';

/**
 * An offer's steps, oldest first, with what was said at each, dated in the dealership's time. Shared
 * by the dealer and the buyer.
 */
export function OfferHistory({ events, timeZone }: { events: OfferEvent[]; timeZone: string }) {
  return (
    <ol className="flex flex-col gap-1.5 border-t pt-2.5">
      {events.map((event) => (
        <li key={event.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 text-xs">
          <span className="min-w-0 break-words">
            {describeOfferEvent(event)}
            {event.note ? (
              <span className="text-muted-foreground block">“{event.note}”</span>
            ) : null}
          </span>
          <time dateTime={event.createdAt} className="text-muted-foreground whitespace-nowrap">
            {formatDay(event.createdAt, timeZone)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/**
 * One offer as the dealership sees it: who, how much, on which car, where it stands, its history, and
 * (while it is in play) what can be done with it.
 */
export function OfferCard({
  offer,
  dealershipId,
  timeZone,
}: {
  offer: DealerOffer;
  dealershipId: string;
  timeZone: string;
}) {
  const can = offerDealerActions(offer.status);
  return (
    <li className="bg-card flex flex-col gap-2.5 rounded-[14px] border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-muted-foreground block text-xs break-words">
            {offer.buyer?.display_name ?? 'A former member'} ·{' '}
            {formatDay(offer.createdAt, timeZone)}
          </span>
          <b className="font-display mt-0.5 block text-[22px] leading-tight font-bold tracking-tight tabular-nums">
            {formatPrice(offer.amountCents)}
          </b>
        </div>
        <OfferBadge status={offer.status} counterCents={offer.counterCents} />
      </div>
      <Link
        href={`/dealer/${dealershipId}/inventory/${offer.listingId}` as Route}
        className="text-muted-foreground self-start text-xs break-words underline-offset-2 hover:underline"
      >
        {offer.vehicleTitle}
      </Link>
      <p className="text-sm">{offerStanding(offer, 'dealer')}</p>
      <OfferHistory events={offer.events} timeZone={timeZone} />
      <OfferActions
        offerId={offer.id}
        can={can}
        amount={formatPrice(offer.amountCents)}
        accepted={offer.status === 'accepted'}
      />
    </li>
  );
}
