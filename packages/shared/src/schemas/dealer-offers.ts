import { z } from 'zod';
import { optionalNote } from './dealer-leads';
import { dollarAmount } from './dealer-listing';

const offerAmount = dollarAmount('Enter your offer in dollars.');

/** A buyer's offer on a dealer's car, in whole dollars, with an optional note. */
export const makeOfferSchema = z.object({
  listingId: z.guid(),
  amount: offerAmount,
  message: optionalNote(1000),
});

/** The buyer coming back with a different amount (on an open offer, or in reply to a counter). */
export const reviseOfferSchema = z.object({
  offerId: z.guid(),
  amount: offerAmount,
  message: optionalNote(1000),
});

/** The dealership naming its own price. */
export const counterOfferSchema = z.object({
  offerId: z.guid(),
  amount: dollarAmount('Enter your counteroffer in dollars.'),
  note: optionalNote(1000),
});

/** Accept, decline or withdraw: which offer, and an optional word to the other side. */
export const offerAnswerSchema = z.object({ offerId: z.guid(), note: optionalNote(1000) });
