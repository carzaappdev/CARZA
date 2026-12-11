'use server';

import { revalidatePath } from 'next/cache';
import { getMyBusinesses, type Enums } from '@carza/db';
import {
  SERVICE_DRAFT_KEY,
  fail,
  hasOpenApplicationFor,
  messageServiceShopSchema,
  ok,
  pauseServiceListingSchema,
  reviewShopApplicationSchema,
  serviceApplicationFromDraft,
  serviceApplicationSchema,
  serviceApplicationUpdateSchema,
  serviceListingSchema,
  type ActionResult,
} from '@carza/shared';
import { firstIssue, refreshDealer } from '@/lib/action-helpers';
import { getServiceMembership, getUser, isAdmin } from '@/lib/auth';
import { serviceApplicationArgs, serviceDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

/**
 * Friendly copy for what the application functions refuse. Their P0001 and 22023 messages are written
 * for people (an application already in review, a ZIP code we don't know).
 */
function applicationError(
  error: { code: string; message: string },
  userId: string,
  action: 'send' | 'change',
) {
  if (error.code === 'P0001') return fail('CONFLICT', error.message);
  if (error.code === '22023') return fail('VALIDATION', error.message);
  if (error.code === '23514')
    return fail('VALIDATION', 'Some details aren’t valid. Check the form and try again.');
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'Too many applications today. Try again tomorrow.');
  if (error.code === '42501')
    return fail(
      'FORBIDDEN',
      action === 'send'
        ? 'Confirm your email address first, then send your application.'
        : 'This application can’t be changed right now.',
    );
  console.error('service application failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t send your application. Try again.');
}

/**
 * Applies for a service shop. The database makes the applicant the owner of a new business and leaves
 * its listing pending: private, and with no Service Tools, until a Carza admin approves it. Nobody
 * can approve their own.
 */
export async function submitServiceApplication(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const parsed = serviceApplicationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const args = await serviceApplicationArgs(supabase, parsed.data);
  if (!args) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  const { data, error } = await supabase.rpc('submit_service_application', args);
  if (error) return applicationError(error, user.id, 'send');
  // A draft saved at sign-up has done its job.
  if (serviceDraft(user)) await supabase.auth.updateUser({ data: { [SERVICE_DRAFT_KEY]: null } });
  return ok({ id: String(data) });
}

export type FinishProblem = 'invalid' | 'zip' | 'conflict' | 'limit' | 'failed';

/**
 * Sends the application a new account saved for itself on Create Service Account, now that the person
 * is signed in (so, where confirmation is on, has proved the business email is theirs), and clears the
 * draft. It takes no input: it only ever submits the signed-in person's own draft, checked in full
 * here and again by the database, which also refuses a second open application. So calling it twice,
 * or being made to call it, can't do anything the person didn't already ask for.
 */
export async function finishServiceApplication(): Promise<
  ActionResult<{ problem: FinishProblem | null }>
> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const draft = serviceDraft(user);
  if (!draft) return ok({ problem: null });

  const supabase = await createClient();
  if (!hasOpenApplicationFor(await getMyBusinesses(supabase, user.id), 'service')) {
    // Anything wrong leaves the draft in place, so the form opens filled in to fix and send again.
    const parsed = serviceApplicationSchema.safeParse(serviceApplicationFromDraft(draft));
    if (!parsed.success) return ok({ problem: 'invalid' });
    const args = await serviceApplicationArgs(supabase, parsed.data);
    if (!args) return ok({ problem: 'zip' });
    const { error } = await supabase.rpc('submit_service_application', args);
    if (error) {
      if (error.code === 'P0001') return ok({ problem: 'conflict' });
      if (error.code === 'CZ429') return ok({ problem: 'limit' });
      console.error('finishServiceApplication failed', { code: error.code, userId: user.id });
      return ok({ problem: 'failed' });
    }
  }
  await supabase.auth.updateUser({ data: { [SERVICE_DRAFT_KEY]: null } });
  return ok({ problem: null });
}

/** Corrects an application that is still open and sends it back to Carza. Its owner only. */
export async function updateServiceApplication(input: unknown): Promise<ActionResult<null>> {
  const parsed = serviceApplicationUpdateSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const args = await serviceApplicationArgs(supabase, parsed.data);
  if (!args) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  const { error } = await supabase.rpc('update_service_application', {
    p_dealership_id: parsed.data.dealershipId,
    ...args,
    p_note: parsed.data.note,
  });
  if (error) return applicationError(error, user.id, 'change');
  revalidatePath('/service-shop/application');
  return ok(null);
}

// ---------------------------------------------------------------------------
// Carza's review
// ---------------------------------------------------------------------------

/**
 * Carza's decision on a shop: approve, ask for more, decline, suspend, reinstate, reopen, or clear its
 * website to be shown. Admins only, never for a business they belong to; the database checks both
 * again, decides only on the version the reviewer saw, and records the decision.
 */
export async function reviewShopApplication(
  input: unknown,
): Promise<ActionResult<{ status: Enums<'verification_status'> }>> {
  const parsed = reviewShopApplicationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can review shops.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('review_shop_application', {
    p_dealership_id: parsed.data.dealershipId,
    p_kind: parsed.data.kind,
    p_action: parsed.data.action,
    p_seen_version: parsed.data.seenVersion,
    p_message: parsed.data.message,
    p_internal_note: parsed.data.internalNote,
  });
  if (error || !data) {
    // P0001 (wrong state, changed since it was read) and 22023 (no reason given) are written for people.
    if (error?.code === 'P0001' || error?.code === '22023') return fail('CONFLICT', error.message);
    if (error?.code === '42501') return fail('FORBIDDEN', error.message);
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'That shop no longer exists.');
    console.error('reviewShopApplication failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save the decision. Try again.');
  }
  revalidatePath('/account/shop-applications');
  // The listing appears in (or leaves) Services with the decision.
  revalidatePath('/parts/services', 'layout');
  return ok({ status: data });
}

// ---------------------------------------------------------------------------
// An approved shop's own listing
// ---------------------------------------------------------------------------

const NOT_ALLOWED = 'Only the shop’s owner and admins can change its listing.';
/** The database allows a shop so many changes to its listing an hour, and a day. */
const TOO_MANY = 'Your listing has been changed a lot today. Try again in a while.';

/**
 * The owner or admin asking, at a business whose service shop Carza has approved. The id comes from
 * the client, so membership, role and approval are looked up here for the signed-in user, and RLS
 * applies the same rule again to the update itself.
 */
async function forShopAdmin(dealershipId: string) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const membership = await getServiceMembership(dealershipId, 'admin');
  if (!membership) return { ok: false as const, failure: fail('FORBIDDEN', NOT_ALLOWED) };
  return { ok: true as const, user, supabase: await createClient() };
}

/**
 * Saves what an approved shop says on its listing: its services, description, phone, hours and where
 * it is. The ZIP code places it: the database takes the city, state and map position from our own
 * table, never from the form. The name is what Carza approved and is not the shop's to change; the
 * logo, cover image and website are the business's (its settings).
 */
export async function updateServiceListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = serviceListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const d = parsed.data;
  const ctx = await forShopAdmin(d.dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('service_shops')
    .update({
      categories: d.categories,
      description: d.description ?? null,
      phone: d.phone,
      address_line1: d.addressLine1 ?? null,
      // A suite or unit means nothing without a street.
      address_line2: d.addressLine1 ? (d.addressLine2 ?? null) : null,
      postal_code: d.postalCode,
      opening_hours: d.hours,
    })
    .eq('dealership_id', d.dealershipId)
    .select('slug');
  if (error || !data.length) {
    if (error?.code === '22023')
      return fail('VALIDATION', 'We don’t recognize that ZIP code. Check it and try again.');
    if (error?.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', TOO_MANY);
    console.error('updateServiceListing failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t save your changes. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  refreshShop(d.dealershipId);
  return ok(null);
}

/**
 * Takes the listing off Services for now, or puts it back. Nothing is lost while it is paused: the
 * listing, the team and the conversations the shop already has all stay.
 */
export async function pauseServiceListing(
  input: unknown,
): Promise<ActionResult<{ paused: boolean }>> {
  const parsed = pauseServiceListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { dealershipId, paused } = parsed.data;
  const ctx = await forShopAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('service_shops')
    .update({ paused })
    .eq('dealership_id', dealershipId)
    .select('paused');
  if (error || !data.length) {
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', TOO_MANY);
    console.error('pauseServiceListing failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t update your listing. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  refreshShop(dealershipId);
  return ok({ paused });
}

/** The shop's own screens and the public ones that show its listing. */
function refreshShop(dealershipId: string) {
  refreshDealer(dealershipId);
  revalidatePath('/parts/services', 'layout');
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/**
 * A member's message to a service shop. Opens their thread with that shop (one per member per shop) or
 * adds to it. The database checks the shop is listed, that the member isn't on its own team, and the
 * rate limits.
 */
export async function messageServiceShop(
  input: unknown,
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = messageServiceShopSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to message the shop.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('start_service_conversation', {
    p_dealership_id: parsed.data.dealershipId,
    p_body: parsed.data.body,
  });
  if (error || !data) {
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'This shop isn’t available right now.');
    // Their own shop, or a shop that has stopped taking messages: both say so in plain words.
    if (error?.code === 'P0001') return fail('FORBIDDEN', error.message);
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve sent a lot of messages. Try again later.');
    console.error('messageServiceShop failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send your message. Try again.');
  }
  return ok({ conversationId: data });
}
