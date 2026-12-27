'use server';

import { revalidatePath } from 'next/cache';
import {
  PRIVATE_LISTING_MOVES,
  fail,
  ok,
  privateListingSchema,
  privateListingStateSchema,
  updatePrivateListingSchema,
  type ActionResult,
  type PrivateListing,
} from '@carza/shared';
import { firstIssue } from '@/lib/action-helpers';
import { getUser } from '@/lib/auth';
import { deleteListingPhotos } from '@/lib/listing-photos';
import { createClient } from '@/lib/supabase/server';

// A member's own cars for sale (Mahdy, 2026-12-14). The database holds the rules (who may sell, how
// many cars, what it takes to go on sale), for these actions and for anyone using the API directly;
// its refusals are written for people and passed on.

/** Your listings and the car's own pages all show its state. */
const refresh = () => revalidatePath('/account/listings', 'layout');

/** The car's details as the database functions take them. */
const carArgs = (d: PrivateListing) => ({
  p_year: d.year,
  p_make_id: d.makeId,
  p_model_id: d.modelId,
  p_mileage: d.mileage,
  p_price_cents: d.price * 100,
  p_postal_code: d.postalCode,
  p_trim_level: d.trim,
  p_vin: d.vin,
  p_body_style: d.bodyStyle,
  p_drivetrain: d.drivetrain,
  p_transmission: d.transmission,
  p_fuel_type: d.fuelType,
  p_exterior_color: d.exteriorColor,
  p_interior_color: d.interiorColor,
  p_description: d.description,
  p_phone: d.phone,
});

/** Friendly copy for what the database refuses. */
function refusal(error: { code: string; message: string }, userId: string) {
  // Five cars already, no photo yet, a sold car: the database says which, in words written for the
  // seller (every P0001 a listing write can raise is; keep it so when adding one).
  if (error.code === 'CZ409' || error.code === 'P0001') return fail('CONFLICT', error.message);
  // These actions only ever write the member's own car, so the one thing refused as "not allowed"
  // is selling without the badge.
  if (error.code === '42501')
    return fail('FORBIDDEN', 'Selling a car on Carza is for verified members.');
  if (error.code === 'P0002') return fail('NOT_FOUND', 'That car isn’t one of your listings.');
  if (error.code === '22023') return fail('VALIDATION', 'We don’t recognize that ZIP code.');
  if (error.code === '23503') return fail('VALIDATION', 'Choose the model again.');
  if (error.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve added a lot of cars today. Try again tomorrow.');
  console.error('private listing change failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that car. Try again.');
}

/** Adds the member's own car as a draft. Photos come next, then it goes on sale. */
export async function createPrivateListing(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = privateListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to sell your car.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_private_listing', carArgs(parsed.data));
  if (error || !data) return refusal(error ?? { code: '', message: '' }, user.id);
  refresh();
  return ok({ id: data });
}

/** Saves an edit to the member's own car. */
export async function updatePrivateListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = updatePrivateListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_private_listing', {
    p_listing_id: parsed.data.listingId,
    ...carArgs(parsed.data),
  });
  if (error) return refusal(error, user.id);
  refresh();
  return ok(null);
}

/** Puts the member's own car on sale, pauses it, brings it back, marks it sold or removes it. */
export async function setPrivateListingState(input: unknown): Promise<ActionResult<null>> {
  const parsed = privateListingStateSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const move = PRIVATE_LISTING_MOVES[parsed.data.action];

  // The seller and the `from` states are part of the write: nobody else's car, and a stale screen
  // can't pause a car that has since sold. RLS and the listings trigger apply the rules again.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('listings')
    .update({ status: move.to })
    .eq('id', parsed.data.listingId)
    .eq('seller_user_id', user.id)
    .in('status', [...move.from])
    .select('id');
  if (error) return refusal(error, user.id);
  if (!data.length)
    return fail('CONFLICT', 'That car has changed since this page loaded. Refresh and try again.');
  if (parsed.data.action === 'remove') await deleteListingPhotos(parsed.data.listingId);
  refresh();
  return ok(null);
}
