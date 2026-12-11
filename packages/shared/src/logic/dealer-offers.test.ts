import { describe, expect, it } from 'vitest';
import { OFFER_STATUSES } from '../constants/enums';
import { counterOfferSchema, makeOfferSchema, offerAnswerSchema } from '../schemas/dealer-offers';
import {
  LIVE_OFFER_STATUSES,
  describeOfferEvent,
  isLiveOffer,
  offerBuyerActions,
  offerDealerActions,
  offerStanding,
} from './dealer-offers';

const ID = '3f2b6c1e-8a4d-4f7b-9c2e-1d5a7b9e0f31';

describe('offer actions', () => {
  it('the dealer answers an open offer once; only the buyer can answer a counter', () => {
    expect(offerDealerActions('open')).toEqual({ accept: true, counter: true, decline: true });
    expect(offerDealerActions('countered')).toEqual({
      accept: false,
      counter: false,
      decline: true,
    });
    expect(offerBuyerActions('countered')).toEqual({ accept: true, revise: true, withdraw: true });
    expect(offerBuyerActions('open')).toEqual({ accept: false, revise: true, withdraw: true });
  });

  it('an accepted offer can still be undone by either side, and nothing else', () => {
    expect(offerDealerActions('accepted')).toEqual({
      accept: false,
      counter: false,
      decline: true,
    });
    expect(offerBuyerActions('accepted')).toEqual({ accept: false, revise: false, withdraw: true });
  });

  it('nothing can be done with an offer that is over', () => {
    for (const status of OFFER_STATUSES.filter((s) => !isLiveOffer(s))) {
      expect(Object.values(offerDealerActions(status))).toEqual([false, false, false]);
      expect(Object.values(offerBuyerActions(status))).toEqual([false, false, false]);
    }
    expect(LIVE_OFFER_STATUSES).toEqual(['open', 'countered', 'accepted']);
  });
});

describe('offerStanding', () => {
  const offer = { status: 'countered' as const, amountCents: 140_000_00, counterCents: 147_000_00 };

  it('tells each side whose turn it is', () => {
    expect(offerStanding({ ...offer, status: 'open', counterCents: null }, 'dealer')).toBe(
      'Waiting for your answer.',
    );
    expect(offerStanding(offer, 'buyer')).toBe('The dealer countered at $147,000.');
    expect(offerStanding(offer, 'dealer')).toBe(
      'You countered at $147,000. Waiting for the buyer.',
    );
  });

  it('never calls an accepted offer a sale', () => {
    const accepted = { status: 'accepted' as const, amountCents: 147_000_00, counterCents: null };
    expect(offerStanding(accepted, 'dealer')).toBe(
      'Agreed at $147,000. Record the sale when it completes.',
    );
    expect(offerStanding(accepted, 'buyer')).not.toMatch(/sold|bought/i);
  });

  it('says the sale was recorded once it has been, and not before', () => {
    const done = { status: 'completed' as const, amountCents: 147_000_00, counterCents: null };
    for (const side of ['buyer', 'dealer'] as const)
      expect(offerStanding(done, side)).toBe(
        'The sale was recorded on Carza. Agreed price: $147,000.',
      );
    expect(describeOfferEvent({ action: 'completed', actorSide: 'system', amountCents: 1 })).toBe(
      'Sale recorded on Carza',
    );
  });

  it('has words for every state', () => {
    for (const status of OFFER_STATUSES)
      for (const side of ['buyer', 'dealer'] as const)
        expect(offerStanding({ ...offer, status }, side)).not.toBe('');
  });
});

describe('describeOfferEvent', () => {
  it('reads as a history line', () => {
    expect(
      describeOfferEvent({ action: 'offered', actorSide: 'buyer', amountCents: 140_000_00 }),
    ).toBe('Buyer offered · $140,000');
    expect(
      describeOfferEvent({ action: 'countered', actorSide: 'dealer', amountCents: 147_000_00 }),
    ).toBe('Dealer countered · $147,000');
    expect(
      describeOfferEvent({ action: 'accepted', actorSide: 'buyer', amountCents: 147_000_00 }),
    ).toBe('Buyer accepted · $147,000');
    expect(describeOfferEvent({ action: 'withdrawn', actorSide: 'system', amountCents: 1 })).toBe(
      'Withdrawn: the buyer left Carza',
    );
    expect(describeOfferEvent({ action: 'closed', actorSide: 'system', amountCents: 1 })).toBe(
      'Closed: the car is no longer for sale',
    );
  });
});

describe('offer forms', () => {
  it('take an amount as people type it, in whole dollars', () => {
    const parsed = makeOfferSchema.parse({ listingId: ID, amount: '$210,500', message: '  ' });
    expect(parsed).toEqual({ listingId: ID, amount: 210_500, message: undefined });
    expect(counterOfferSchema.parse({ offerId: ID, amount: '215000' }).amount).toBe(215_000);
  });

  it('refuse an amount that is missing, tiny, or not a number', () => {
    for (const amount of ['', 'lots', '50', '12.50', '-5000', '99999999999'])
      expect(makeOfferSchema.safeParse({ listingId: ID, amount }).success).toBe(false);
    expect(
      counterOfferSchema.safeParse({ offerId: ID, amount: '' }).error?.issues[0]?.message,
    ).toBe('Enter your counteroffer in dollars.');
  });

  it('need to know which offer is being answered', () => {
    expect(offerAnswerSchema.safeParse({ offerId: 'nope' }).success).toBe(false);
    expect(offerAnswerSchema.parse({ offerId: ID, note: ' Thanks ' })).toEqual({
      offerId: ID,
      note: 'Thanks',
    });
  });
});
