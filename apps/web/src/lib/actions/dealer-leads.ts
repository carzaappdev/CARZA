'use server';

import { revalidatePath } from 'next/cache';
import {
  cancelTestDriveSchema,
  fail,
  leadStatusSchema,
  messageDealerSchema,
  messageTestDriveBuyerSchema,
  ok,
  requestTestDriveSchema,
  rescheduleTestDriveSchema,
  respondTestDriveSchema,
  testDriveIdSchema,
  zonedInputToIso,
  type ActionResult,
} from '@carza/shared';
import { firstIssue, refreshDealer } from '@/lib/action-helpers';
import { getDealerMembership, getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

// ---------------------------------------------------------------------------
// Buyers
// ---------------------------------------------------------------------------

/**
 * A buyer's message to the dealer about a car. Opens their thread about that car (one per buyer per
 * car) or adds to it. The database checks the car is on sale from an approved dealership, that the
 * buyer isn't that dealership's own staff, and the rate limits.
 */
export async function messageDealer(
  input: unknown,
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = messageDealerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to message the dealer.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('start_conversation', {
    p_listing_id: parsed.data.listingId,
    p_body: parsed.data.body,
  });
  if (error || !data) {
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'This car is no longer available.');
    if (error?.code === 'P0001') return fail('FORBIDDEN', 'This is your own dealership’s car.');
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve sent a lot of messages. Try again later.');
    console.error('messageDealer failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send your message. Try again.');
  }
  return ok({ conversationId: data });
}

/**
 * A buyer asks for a test drive at one to three times. The times are typed as the dealership's local
 * time, so they are converted with the dealership's own time zone, looked up here on the server.
 */
export async function requestTestDrive(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = requestTestDriveSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to request a test drive.');

  const supabase = await createClient();
  const { data: listing } = await supabase
    .from('listings')
    .select('dealership:dealerships!listings_seller_dealership_id_fkey ( timezone )')
    .eq('id', parsed.data.listingId)
    .maybeSingle();
  const timeZone = listing?.dealership?.timezone;
  if (!timeZone) return fail('NOT_FOUND', 'Test drives aren’t available for this car.');
  const times = parsed.data.times.map((t) => zonedInputToIso(t, timeZone));
  if (times.some((t) => t === null)) return fail('VALIDATION', 'Choose a date and time.');

  const { data, error } = await supabase.rpc('request_test_drive', {
    p_listing_id: parsed.data.listingId,
    p_proposed_times: times as string[],
    p_note: parsed.data.note,
  });
  if (error || !data) {
    if (error?.code === 'P0002')
      return fail('NOT_FOUND', 'Test drives aren’t available for this car.');
    if (error?.code === 'P0001') return fail('FORBIDDEN', 'This is your own dealership’s car.');
    if (error?.code === '22023')
      return fail('VALIDATION', 'Choose times at least an hour from now, within the next 60 days.');
    if (error?.code === '23505')
      return fail('CONFLICT', 'You already have a test drive request for this car.');
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve asked for a lot of test drives. Try again later.');
    console.error('requestTestDrive failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send your request. Try again.');
  }
  revalidatePath('/account/test-drives');
  return ok({ id: data });
}

/** Either side cancels a test drive that hasn't happened. The database tells the other side. */
export async function cancelTestDrive(input: unknown): Promise<ActionResult<null>> {
  const parsed = cancelTestDriveSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  // Read as the user: RLS returns it only to the requester and the approved dealership's staff.
  const { data: request } = await supabase
    .from('test_drive_requests')
    .select('dealership_id')
    .eq('id', parsed.data.requestId)
    .maybeSingle();
  if (!request) return fail('NOT_FOUND', 'That test drive isn’t available.');
  const { error } = await supabase.rpc('cancel_test_drive', {
    p_request_id: parsed.data.requestId,
    p_note: parsed.data.note,
  });
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That test drive isn’t available.');
    console.error('cancelTestDrive failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t cancel. Try again.');
  }
  revalidatePath('/account/test-drives');
  refreshDealer(request.dealership_id);
  return ok(null);
}

// ---------------------------------------------------------------------------
// Dealership staff
// ---------------------------------------------------------------------------

/**
 * The staff member asking, for a test drive of theirs. The request id comes from the client, so the
 * row is read as the user and the user must belong to that approved dealership; the database checks
 * the same again in the function that does the work.
 */
async function forTestDrive(requestId: string) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const supabase = await createClient();
  const { data: request } = await supabase
    .from('test_drive_requests')
    .select('dealership_id')
    .eq('id', requestId)
    .maybeSingle();
  const membership = request ? await getDealerMembership(request.dealership_id) : null;
  if (!request || !membership)
    return { ok: false as const, failure: fail('NOT_FOUND', 'That test drive isn’t yours.') };
  return { ok: true as const, user, supabase, dealership: membership.dealership };
}

function testDriveError(error: { code: string; message: string }, userId: string) {
  // "Already answered", "choose a time in the future": written for people.
  if (error.code === 'P0001' || error.code === '22023') return fail('CONFLICT', error.message);
  if (error.code === '23P01')
    return fail('CONFLICT', 'Another test drive of this car is already confirmed for that time.');
  if (error.code === 'P0002') return fail('NOT_FOUND', 'That test drive isn’t yours.');
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve moved a lot of test drives. Try again in a little while.');
  console.error('test drive action failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that. Try again.');
}

/** Confirms a request at a time (given in the dealership's time zone), or declines it. */
export async function respondTestDrive(input: unknown): Promise<ActionResult<null>> {
  const parsed = respondTestDriveSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forTestDrive(parsed.data.requestId);
  if (!ctx.ok) return ctx.failure;
  const { decision, time, note, requestId } = parsed.data;
  const at = decision === 'confirm' ? zonedInputToIso(time, ctx.dealership.timezone) : null;
  if (decision === 'confirm' && !at) return fail('VALIDATION', 'Choose a date and time.');

  const { error } = await ctx.supabase.rpc('respond_test_drive', {
    p_request_id: requestId,
    p_confirm: decision === 'confirm',
    p_time: at ?? undefined,
    p_note: note,
  });
  if (error) return testDriveError(error, ctx.user.id);
  refreshDealer(ctx.dealership.id);
  return ok(null);
}

/** Moves a confirmed test drive to another time (in the dealership's time zone). */
export async function rescheduleTestDrive(input: unknown): Promise<ActionResult<null>> {
  const parsed = rescheduleTestDriveSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forTestDrive(parsed.data.requestId);
  if (!ctx.ok) return ctx.failure;
  const at = zonedInputToIso(parsed.data.time, ctx.dealership.timezone);
  if (!at) return fail('VALIDATION', 'Choose a date and time.');

  const { error } = await ctx.supabase.rpc('reschedule_test_drive', {
    p_request_id: parsed.data.requestId,
    p_time: at,
    p_note: parsed.data.note,
  });
  if (error) return testDriveError(error, ctx.user.id);
  refreshDealer(ctx.dealership.id);
  return ok(null);
}

/** Marks a confirmed test drive as having happened. */
export async function completeTestDrive(input: unknown): Promise<ActionResult<null>> {
  const parsed = testDriveIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const ctx = await forTestDrive(parsed.data.requestId);
  if (!ctx.ok) return ctx.failure;
  const { error } = await ctx.supabase.rpc('complete_test_drive', {
    p_request_id: parsed.data.requestId,
  });
  if (error) return testDriveError(error, ctx.user.id);
  refreshDealer(ctx.dealership.id);
  return ok(null);
}

/**
 * The dealership's message to the buyer of a test drive. It goes into their thread about that car, which
 * the database opens when there is none, so a buyer who only asked for a drive can be written to.
 */
export async function messageTestDriveBuyer(
  input: unknown,
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = messageTestDriveBuyerSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forTestDrive(parsed.data.requestId);
  if (!ctx.ok) return ctx.failure;
  const { data, error } = await ctx.supabase.rpc('message_test_drive_buyer', {
    p_request_id: parsed.data.requestId,
    p_body: parsed.data.body,
  });
  if (error?.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve sent a lot of messages. Try again later.');
  if (error) return testDriveError(error, ctx.user.id);
  refreshDealer(ctx.dealership.id);
  return ok({ conversationId: data });
}

/** Marks a lead in progress, won or lost. */
export async function setLeadStatus(input: unknown): Promise<ActionResult<null>> {
  const parsed = leadStatusSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const { data: lead } = await supabase
    .from('conversations')
    .select('dealership_id')
    .eq('id', parsed.data.conversationId)
    .not('dealership_id', 'is', null)
    .maybeSingle();
  const membership = lead?.dealership_id ? await getDealerMembership(lead.dealership_id) : null;
  if (!lead?.dealership_id || !membership) return fail('NOT_FOUND', 'That lead isn’t yours.');

  const { error } = await supabase.rpc('set_lead_status', {
    p_conversation_id: parsed.data.conversationId,
    p_status: parsed.data.status,
  });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That lead isn’t yours.');
    console.error('setLeadStatus failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update the lead. Try again.');
  }
  refreshDealer(lead.dealership_id);
  return ok(null);
}
