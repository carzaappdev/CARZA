'use server';

import { revalidatePath } from 'next/cache';
import {
  counterOfferSchema,
  fail,
  makeOfferSchema,
  offerAnswerSchema,
  ok,
  reviseOfferSchema,
  type ActionResult,
} from '@carza/shared';
import { getDealerMembership, getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? 'Check the form and try again.';

const NOT_FOUND = 'That offer isn’t available.';

function offerError(error: { code: string; message: string }, userId: string) {
  // "Already answered", "another offer is already accepted", "enter your counteroffer": the database
  // writes these for people, and they are the whole point of asking it.
  if (error.code === '22023') return fail('VALIDATION', error.message);
  if (error.code === 'P0001') return fail('CONFLICT', error.message);
  if (error.code === 'P0002') return fail('NOT_FOUND', NOT_FOUND);
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve made a lot of offers. Try again later.');
  console.error('offer action failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that. Try again.');
}

// ---------------------------------------------------------------------------
// Buyers
// ---------------------------------------------------------------------------

/**
 * A buyer's offer on a dealer's car. The database checks the car is on sale from an approved
 * dealership, that the buyer isn't its own staff and has no other offer in play on it, and the limits.
 */
export async function makeOffer(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = makeOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to make an offer.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('make_offer', {
    p_listing_id: parsed.data.listingId,
    p_amount_cents: parsed.data.amount * 100,
    p_message: parsed.data.message,
  });
  if (error || !data) {
    if (error?.code === 'P0002')
      return fail('NOT_FOUND', 'Offers aren’t being taken on this car right now.');
    if (error) return offerError(error, user.id);
    return fail('INTERNAL', 'Couldn’t send your offer. Try again.');
  }
  revalidatePath('/account/offers');
  revalidatePath(`/listings/${parsed.data.listingId}`);
  return ok({ id: data });
}

/**
 * The buyer's side of an offer of theirs: accept the dealer's counter, come back with another amount,
 * or withdraw. The offer id comes from the client; the database acts only if it is this user's offer.
 */
async function answerOffer(
  offerId: string,
  action: 'accept' | 'revise' | 'withdraw',
  amount?: number,
  message?: string,
): Promise<ActionResult<null>> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const supabase = await createClient();
  // Read as the user: RLS returns it only to the buyer who made it (and the dealership's staff).
  const { data: offer } = await supabase
    .from('offers')
    .select('listing_id, dealership_id')
    .eq('id', offerId)
    .eq('buyer_id', user.id)
    .maybeSingle();
  if (!offer) return fail('NOT_FOUND', NOT_FOUND);

  const { error } = await supabase.rpc('answer_offer', {
    p_offer_id: offerId,
    p_action: action,
    p_amount_cents: amount === undefined ? undefined : amount * 100,
    p_message: message,
  });
  if (error) return offerError(error, user.id);
  revalidatePath('/account/offers');
  revalidatePath(`/listings/${offer.listing_id}`);
  revalidatePath(`/dealer/${offer.dealership_id}`, 'layout');
  return ok(null);
}

export async function acceptCounteroffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = offerAnswerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  return answerOffer(parsed.data.offerId, 'accept');
}

export async function reviseOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = reviseOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  return answerOffer(parsed.data.offerId, 'revise', parsed.data.amount, parsed.data.message);
}

export async function withdrawOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = offerAnswerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  return answerOffer(parsed.data.offerId, 'withdraw', undefined, parsed.data.note);
}

// ---------------------------------------------------------------------------
// Dealership staff
// ---------------------------------------------------------------------------

/**
 * The dealership answers an offer on one of its cars. The offer id comes from the client, so the row
 * is read as the user (RLS shows a dealership's offers to its own staff only) and the user must
 * belong to that approved dealership; the database checks the same again, under a lock, so an offer
 * is answered once however many people press at the same time.
 */
async function respondToOffer(
  offerId: string,
  action: 'accept' | 'counter' | 'decline',
  counter?: number,
  note?: string,
): Promise<ActionResult<null>> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const supabase = await createClient();
  const { data: offer } = await supabase
    .from('offers')
    .select('dealership_id')
    .eq('id', offerId)
    .maybeSingle();
  const membership = offer ? await getDealerMembership(offer.dealership_id) : null;
  if (!offer || !membership) return fail('NOT_FOUND', 'That offer isn’t on one of your cars.');

  const { error } = await supabase.rpc('respond_to_offer', {
    p_offer_id: offerId,
    p_action: action,
    p_counter_cents: counter === undefined ? undefined : counter * 100,
    p_note: note,
  });
  if (error) return offerError(error, user.id);
  revalidatePath(`/dealer/${offer.dealership_id}`, 'layout');
  return ok(null);
}

/** Agrees the buyer's price. This is not a sale: the car stays listed until the sale is recorded. */
export async function acceptOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = offerAnswerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  return respondToOffer(parsed.data.offerId, 'accept', undefined, parsed.data.note);
}

export async function counterOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = counterOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  return respondToOffer(parsed.data.offerId, 'counter', parsed.data.amount, parsed.data.note);
}

export async function declineOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = offerAnswerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  return respondToOffer(parsed.data.offerId, 'decline', undefined, parsed.data.note);
}
