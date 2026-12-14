'use server';

import { revalidatePath } from 'next/cache';
import {
  fail,
  listingIdSchema,
  ok,
  resolveReportSchema,
  setCreatorSchema,
  setFeaturedSchema,
  setVerifiedSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser, isAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const REMOVABLE = { post: 'posts', reel: 'reels', event: 'events' } as const;

/**
 * Admins only. "remove" deletes the reported post, reel or event (RLS lets admins delete them) and
 * resolves every open report on it; "dismiss" closes every open report on it.
 */
export async function resolveReport(input: unknown): Promise<ActionResult<null>> {
  const parsed = resolveReportSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const supabase = await createClient();
  const { data: report, error: readError } = await supabase
    .from('reports')
    .select('id, target_type, target_id')
    .eq('id', parsed.data.reportId)
    .maybeSingle();
  if (readError || !report) return fail('NOT_FOUND', 'That report is gone.');

  // A decision covers every open report on the same thing, so duplicates don't linger in the queue.
  if (parsed.data.decision === 'remove') {
    const table =
      report.target_type in REMOVABLE
        ? REMOVABLE[report.target_type as keyof typeof REMOVABLE]
        : null;
    if (table) {
      const { error } = await supabase.from(table).delete().eq('id', report.target_id);
      if (error) {
        console.error('resolveReport delete failed', { code: error.code, reportId: report.id });
        return fail('INTERNAL', 'Couldn’t remove it. Try again.');
      }
    }
  }
  const { error } = await supabase
    .from('reports')
    .update({
      status: parsed.data.decision === 'remove' ? 'resolved' : 'dismissed',
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
    })
    .eq('target_type', report.target_type)
    .eq('target_id', report.target_id)
    .in('status', ['open', 'reviewing']);
  if (error) return fail('INTERNAL', 'Couldn’t update the report.');
  revalidatePath('/account/reports');
  return ok(null);
}

/** Admins only: feature someone in "who to follow" (the database checks the role too). */
export async function setFeatured(input: unknown): Promise<ActionResult<{ featured: boolean }>> {
  const parsed = setFeaturedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, featured } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_featured', {
    p_user_id: userId,
    p_featured: featured,
  });
  if (error) {
    console.error('setFeatured failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  revalidatePath('/u/[username]', 'page');
  return ok({ featured });
}

/**
 * Admins only: approve someone as a Carza Creator, or take that back (the database checks the role too).
 * Creators show Collections where everyone else shows My Garage.
 */
export async function setCreator(input: unknown): Promise<ActionResult<{ creator: boolean }>> {
  const parsed = setCreatorSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, creator } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_creator', {
    p_user_id: userId,
    p_creator: creator,
  });
  if (error) {
    console.error('setCreator failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  revalidatePath('/u/[username]', 'page');
  return ok({ creator });
}

/**
 * Admins only: give a member the verified badge (the blue check on their picture), or take it back.
 * The database checks the role too. Nobody can apply for one: this is the only way to get it.
 */
export async function setVerified(input: unknown): Promise<ActionResult<{ verified: boolean }>> {
  const parsed = setVerifiedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, verified } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_verified', {
    p_user_id: userId,
    p_verified: verified,
  });
  if (error) {
    console.error('setVerified failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  // Their picture is on every screen, not only their profile.
  revalidatePath('/', 'layout');
  return ok({ verified });
}

/**
 * Admins only: take a member's car off Carza for good (the database checks the role too, and keeps
 * the listing as a record). For a car that shouldn't be here; the seller can't bring it back.
 */
export async function removeListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { error } = await (
    await createClient()
  ).rpc('admin_remove_listing', { p_listing_id: parsed.data.listingId });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That listing isn’t there anymore.');
    console.error('removeListing failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove it. Try again.');
  }
  revalidatePath('/account/listings', 'layout');
  return ok(null);
}
