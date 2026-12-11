import type { OfferStatus } from '../constants/enums';
import { formatPrice } from './format';

export const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  open: 'Open',
  countered: 'Countered',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  closed: 'Closed',
  completed: 'Completed',
};

/** Offers still in play: waiting on one side, or agreed and waiting for the sale to be recorded. */
export const LIVE_OFFER_STATUSES = [
  'open',
  'countered',
  'accepted',
] as const satisfies readonly OfferStatus[];

export const isLiveOffer = (status: OfferStatus) =>
  (LIVE_OFFER_STATUSES as readonly OfferStatus[]).includes(status);

/** What the dealership can do with an offer in this state. Mirrors respond_to_offer. */
export function offerDealerActions(status: OfferStatus) {
  return {
    accept: status === 'open',
    counter: status === 'open',
    // Declining an accepted offer is how a deal that fell through is undone.
    decline: isLiveOffer(status),
  };
}

/** What the buyer can do with their offer in this state. Mirrors answer_offer. */
export function offerBuyerActions(status: OfferStatus) {
  return {
    accept: status === 'countered',
    revise: status === 'open' || status === 'countered',
    withdraw: isLiveOffer(status),
  };
}

type Standing = { status: OfferStatus; amountCents: number; counterCents: number | null };

/**
 * Where an offer stands, in a line, for the side reading it. An accepted offer is an agreed price and
 * says so: the car is not sold until the dealer records the sale.
 */
export function offerStanding(offer: Standing, side: 'buyer' | 'dealer'): string {
  const counter = offer.counterCents === null ? '' : formatPrice(offer.counterCents);
  switch (offer.status) {
    case 'open':
      return side === 'dealer' ? 'Waiting for your answer.' : 'Waiting for the dealer’s answer.';
    case 'countered':
      return side === 'dealer'
        ? `You countered at ${counter}. Waiting for the buyer.`
        : `The dealer countered at ${counter}.`;
    case 'accepted':
      return side === 'dealer'
        ? `Agreed at ${formatPrice(offer.amountCents)}. Record the sale when it completes.`
        : `Agreed at ${formatPrice(offer.amountCents)}. The dealer will be in touch to complete the sale.`;
    case 'declined':
      return side === 'dealer' ? 'You declined this offer.' : 'The dealer declined this offer.';
    case 'withdrawn':
      return side === 'dealer' ? 'The buyer withdrew this offer.' : 'You withdrew this offer.';
    case 'closed':
      return 'Closed: the car is no longer for sale.';
    case 'completed':
      return `The sale was recorded on Carza. Agreed price: ${formatPrice(offer.amountCents)}.`;
  }
}

/** One step in an offer's history, as either side reads it: "Dealer countered · $147,000". */
export function describeOfferEvent(event: {
  action: string;
  actorSide: string;
  amountCents: number | null;
}): string {
  const who = event.actorSide === 'dealer' ? 'Dealer' : 'Buyer';
  const amount = event.amountCents === null ? '' : ` · ${formatPrice(event.amountCents)}`;
  switch (event.action) {
    case 'offered':
      return `Buyer offered${amount}`;
    case 'revised':
      return `Buyer made a new offer${amount}`;
    case 'countered':
      return `Dealer countered${amount}`;
    case 'accepted':
      return `${who} accepted${amount}`;
    case 'declined':
      return 'Dealer declined';
    case 'withdrawn':
      return event.actorSide === 'system'
        ? 'Withdrawn: the buyer left Carza'
        : 'Buyer withdrew the offer';
    case 'closed':
      return 'Closed: the car is no longer for sale';
    case 'completed':
      return 'Sale recorded on Carza';
    default:
      return 'Updated';
  }
}
