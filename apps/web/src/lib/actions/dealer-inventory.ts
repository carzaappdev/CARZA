'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { userAgent } from 'next/server';
import {
  addListingPhotosSchema,
  createDealerListingSchema,
  fail,
  importDealerListingsSchema,
  listingIdSchema,
  listingPhotoIdSchema,
  listingStateSchema,
  ok,
  recordSaleSchema,
  reorderListingPhotosSchema,
  updateDealerListingSchema,
  type ActionResult,
  type DealerListing,
  type ListingStateAction,
  type ListingStatus,
} from '@carza/shared';
import { serverEnv } from '@/env/server';
import { firstIssue, refreshDealer } from '@/lib/action-helpers';
import { getDealerMembership, getUser } from '@/lib/auth';
import { deleteListingPhotos } from '@/lib/listing-photos';
import { senderHash } from '@/lib/sender-hash';
import { deleteFiles } from '@/lib/stored-files';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const NOT_YOURS = 'That car isn’t in your inventory.';

/** The states each move applies to, and the one it leaves the car in. */
const MOVES = {
  publish: { from: ['draft'], to: 'active' },
  pause: { from: ['active', 'pending'], to: 'paused' },
  resume: { from: ['paused'], to: 'active' },
  remove: { from: ['active', 'pending', 'paused'], to: 'removed' },
} satisfies Record<
  Exclude<ListingStateAction, 'delete'>,
  { from: ListingStatus[]; to: ListingStatus }
>;

/**
 * Who is asking, and which of their dealerships this listing belongs to. The listing id comes from the
 * client, so nothing about it is trusted: the row is read as the user (RLS shows a dealership's cars in
 * every state to its own staff only), and the user must be a member of that approved dealership.
 * The database applies the same rule again to whatever the action then does.
 *
 * With `ownCar`, a member's own car passes too: its photos are managed the same way, from Your
 * listings. `refresh` re-renders the screens that show the car.
 */
async function forListing(listingId: string, { ownCar = false } = {}) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const supabase = await createClient();
  const { data: listing } = await supabase
    .from('listings')
    .select('id, seller_user_id, seller_dealership_id')
    .eq('id', listingId)
    .maybeSingle();
  if (ownCar && listing?.seller_user_id === user.id)
    return {
      ok: true as const,
      user,
      supabase,
      refresh: () => revalidatePath('/account/listings', 'layout'),
    };
  const dealershipId = listing?.seller_dealership_id;
  const membership = dealershipId ? await getDealerMembership(dealershipId) : null;
  if (!dealershipId || !membership)
    return { ok: false as const, failure: fail('NOT_FOUND', NOT_YOURS) };
  return { ok: true as const, user, supabase, refresh: () => refreshDealer(dealershipId) };
}

/** The car's details as the database functions take them. */
const carArgs = (d: DealerListing) => ({
  p_year: d.year,
  p_make_id: d.makeId,
  p_model_id: d.modelId,
  p_mileage: d.mileage,
  p_price_cents: d.price * 100,
  p_condition: d.condition,
  p_trim_level: d.trim,
  p_vin: d.vin,
  p_stock_number: d.stockNumber,
  p_body_style: d.bodyStyle,
  p_drivetrain: d.drivetrain,
  p_transmission: d.transmission,
  p_fuel_type: d.fuelType,
  p_exterior_color: d.exteriorColor,
  p_interior_color: d.interiorColor,
  p_description: d.description,
});

/** Friendly copy for what the database refuses when a car is saved. */
function saveError(error: { code: string; message: string }, userId: string) {
  if (error.code === '23505')
    return fail('CONFLICT', 'That stock number is already used by another car.');
  if (error.code === '23503') return fail('VALIDATION', 'Choose the model again.');
  if (error.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
  if (error.code === 'P0001') return fail('CONFLICT', error.message);
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve added a lot of cars today. Try again tomorrow.');
  if (error.code === '42501' || error.code === 'P0002') return fail('FORBIDDEN', NOT_YOURS);
  console.error('dealer listing save failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that car. Try again.');
}

/** Adds a car to a dealership's inventory, as a draft or straight on sale. */
export async function createDealerListing(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createDealerListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  if (!(await getUser())) return fail('UNAUTHENTICATED', 'Log in first.');
  const membership = await getDealerMembership(parsed.data.dealershipId);
  if (!membership) return fail('FORBIDDEN', 'You can’t add cars for this dealership.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_dealer_listing', {
    p_dealership_id: parsed.data.dealershipId,
    p_publish: parsed.data.publish,
    ...carArgs(parsed.data),
  });
  if (error || !data) return saveError(error ?? { code: '', message: '' }, membership.user.id);
  refreshDealer(parsed.data.dealershipId);
  return ok({ id: data });
}

/**
 * Adds some of the cars of an imported list to a dealership's inventory, as drafts, one after the other.
 * A car the database refuses doesn't stop the others: the answer says, car by car, what was wrong, or
 * null for a car that was added.
 */
export async function importDealerListings(
  input: unknown,
): Promise<ActionResult<(string | null)[]>> {
  const parsed = importDealerListingsSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const { dealershipId, cars } = parsed.data;
  if (!(await getUser())) return fail('UNAUTHENTICATED', 'Log in first.');
  const membership = await getDealerMembership(dealershipId);
  if (!membership) return fail('FORBIDDEN', 'You can’t add cars for this dealership.');

  const supabase = await createClient();
  const refused: (string | null)[] = [];
  for (const car of cars) {
    const { error } = await supabase.rpc('create_dealer_listing', {
      p_dealership_id: dealershipId,
      p_publish: false,
      ...carArgs(car),
    });
    const answer = error ? saveError(error, membership.user.id) : ok(null);
    refused.push(answer.ok ? null : answer.error.message);
  }
  refreshDealer(dealershipId);
  return ok(refused);
}

/** Saves an edit to a car and its listing. */
export async function updateDealerListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = updateDealerListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forListing(parsed.data.listingId);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('update_dealer_listing', {
    p_listing_id: parsed.data.listingId,
    ...carArgs(parsed.data),
  });
  if (error) return saveError(error, ctx.user.id);
  ctx.refresh();
  return ok(null);
}

/** Publishes a draft, pauses a car that is on sale, brings a paused car back, or deletes a car. */
export async function setListingState(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingStateSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const ctx = await forListing(parsed.data.listingId);
  if (!ctx.ok) return ctx.failure;
  const { action, listingId } = parsed.data;

  // The states it can come from are part of the write, so a stale screen can't pause a car that has
  // since sold.
  const query =
    action === 'delete'
      ? ctx.supabase.from('listings').delete().eq('id', listingId).eq('status', 'draft')
      : ctx.supabase
          .from('listings')
          .update({ status: MOVES[action].to })
          .eq('id', listingId)
          .in('status', MOVES[action].from);
  const { data, error } = await query.select('id');
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    // Deleting a car that has been on sale is for the owner and admins (the database says so).
    if (error.code === '42501') return fail('FORBIDDEN', error.message);
    console.error('setListingState failed', { code: error.code, action, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t update that car. Try again.');
  }
  if (!data.length)
    return fail('CONFLICT', 'That car has changed since this page loaded. Refresh and try again.');
  if (action === 'delete' || action === 'remove') await deleteListingPhotos(listingId);
  ctx.refresh();
  return ok(null);
}

/**
 * Records that a car sold: on Carza or elsewhere, for how much, and when. The database does this once
 * only, however many people press the button.
 */
export async function recordListingSale(input: unknown): Promise<ActionResult<null>> {
  const parsed = recordSaleSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forListing(parsed.data.listingId);
  if (!ctx.ok) return ctx.failure;
  const { listingId, source, amount, soldOn, note } = parsed.data;

  const { error } = await ctx.supabase.rpc('record_listing_sale', {
    p_listing_id: listingId,
    p_source: source,
    p_amount_cents: amount * 100,
    // Noon UTC on the chosen day: the same calendar day in every US time zone.
    p_sold_at: soldOn ? `${soldOn}T12:00:00Z` : undefined,
    p_note: note,
  });
  if (error) {
    // Already sold, not listed, or a date outside the car's time with the dealer: written for people.
    if (error.code === 'P0001' || error.code === '22023') return fail('CONFLICT', error.message);
    if (error.code === 'P0002') return fail('NOT_FOUND', NOT_YOURS);
    console.error('recordListingSale failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t record the sale. Try again.');
  }
  ctx.refresh();
  return ok(null);
}

/** Takes a sale that was a mistake off the record: the car goes back to Paused. Owner and admins only. */
export async function undoListingSale(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const ctx = await forListing(parsed.data.listingId);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('undo_listing_sale', {
    p_listing_id: parsed.data.listingId,
  });
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    if (error.code === '42501') return fail('FORBIDDEN', error.message);
    if (error.code === 'P0002') return fail('NOT_FOUND', NOT_YOURS);
    console.error('undoListingSale failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t undo the sale. Try again.');
  }
  ctx.refresh();
  return ok(null);
}

/** Adds photos that were just uploaded to the listing's folder, after the ones already there. */
export async function addListingPhotos(input: unknown): Promise<ActionResult<null>> {
  const parsed = addListingPhotosSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forListing(parsed.data.listingId, { ownCar: true });
  if (!ctx.ok) return ctx.failure;
  const { photos, listingId } = parsed.data;

  const { error } = await ctx.supabase.rpc('add_listing_photos', {
    p_listing_id: listingId,
    p_paths: photos.map((p) => p.path),
    p_widths: photos.map((p) => p.width),
    p_heights: photos.map((p) => p.height),
  });
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    if (error.code === 'P0002' || error.code === '42501') return fail('FORBIDDEN', NOT_YOURS);
    console.error('addListingPhotos failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save those photos. Try again.');
  }
  ctx.refresh();
  return ok(null);
}

/** Puts the listing's photos in a new order. The first is the cover. */
export async function reorderListingPhotos(input: unknown): Promise<ActionResult<null>> {
  const parsed = reorderListingPhotosSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const ctx = await forListing(parsed.data.listingId, { ownCar: true });
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('reorder_listing_photos', {
    p_listing_id: parsed.data.listingId,
    p_photo_ids: parsed.data.photoIds,
  });
  if (error) {
    if (error.code === '22023')
      return fail('CONFLICT', 'The photos changed since this page loaded. Refresh and try again.');
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    console.error('reorderListingPhotos failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t reorder the photos. Try again.');
  }
  ctx.refresh();
  return ok(null);
}

/** Removes one photo from a listing, and deletes the file. */
export async function removeListingPhoto(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingPhotoIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const supabase = await createClient();
  const { data: photo } = await supabase
    .from('listing_photos')
    .select('listing_id')
    .eq('id', parsed.data.photoId)
    .maybeSingle();
  const ctx = photo ? await forListing(photo.listing_id, { ownCar: true }) : null;
  if (!ctx?.ok) return fail('NOT_FOUND', NOT_YOURS);

  // RLS lets only someone who can manage the listing delete the row, and Storage applies the same rule
  // to the file. Nothing comes back for a sold or removed listing: its photos are part of the record.
  const { data, error } = await supabase
    .from('listing_photos')
    .delete()
    .eq('id', parsed.data.photoId)
    .select('storage_path')
    .maybeSingle();
  if (error) {
    console.error('removeListingPhoto failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove that photo. Try again.');
  }
  if (!data) return fail('CONFLICT', 'This photo can’t be removed.');
  await deleteFiles(supabase, 'listing-photos', [data.storage_path]);
  ctx.refresh();
  return ok(null);
}

/**
 * Counts a view of a car for the dealer's numbers: once a day per car for each member, never the dealer's
 * own staff, and once a day per car for each network address of people without an account. Open without
 * signing in, as the car's page is. Best effort, and silent: the page works the same whether or not it
 * counts.
 */
export async function recordListingView(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { listingId } = parsed.data;
  if (!(await getUser())) {
    await recordVisit(listingId);
    return ok(null);
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_listing_view', { p_listing_id: listingId });
  if (error) console.error('recordListingView failed', { code: error.code });
  return ok(null);
}

/**
 * A view by someone without an account, unless it's a search engine. Counted with the secret key: a
 * browser that could call the count itself could say it is someone new every time, and only the server
 * knows the address. The hash is made with the day, so an address has another one tomorrow.
 */
async function recordVisit(listingId: string) {
  const key = serverEnv.SUPABASE_SECRET_KEY;
  const admin = createAdminClient();
  if (!key || !admin || userAgent({ headers: await headers() }).isBot) return;
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await admin.rpc('record_listing_visit', {
    p_listing_id: listingId,
    p_visitor: await senderHash(key, `car-view:${today}:`),
  });
  if (error) console.error('recordListingView failed', { code: error.code });
}
