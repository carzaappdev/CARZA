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

type Client = Awaited<ReturnType<typeof createClient>>;
type Files = { bucket: 'post-photos' | 'reels'; paths: string[] };

/**
 * Deletes a reported post, reel or event (RLS lets admins) and answers with the files it had, so they
 * can go too. Null for anything else a report can be about, and `false` if the delete failed.
 */
async function takeDown(supabase: Client, type: string, id: string): Promise<Files | null | false> {
  if (type === 'post') {
    const { data, error } = await supabase.from('posts').delete().eq('id', id).select('photos');
    if (error) return false;
    const photos = data[0]?.photos;
    return {
      bucket: 'post-photos',
      paths: (Array.isArray(photos) ? photos : []).flatMap((p) =>
        p && typeof p === 'object' && 'path' in p && typeof p.path === 'string' ? [p.path] : [],
      ),
    };
  }
  if (type === 'reel') {
    const { data, error } = await supabase
      .from('reels')
      .delete()
      .eq('id', id)
      .select('video_path, poster_path');
    if (error) return false;
    return { bucket: 'reels', paths: data.flatMap((r) => [r.video_path, r.poster_path]) };
  }
  if (type === 'event') {
    const { data, error } = await supabase
      .from('events')
      .delete()
      .eq('id', id)
      .select('cover_path');
    if (error) return false;
    return {
      bucket: 'post-photos',
      paths: data.flatMap((e) => (e.cover_path ? [e.cover_path] : [])),
    };
  }
  return null;
}

/**
 * Admins only. "remove" deletes the reported post, reel or event, with its photos and video (the
 * database lets Carza's admins remove those files: a thing taken down must not stay reachable by its
 * address), and resolves every open report on it; "dismiss" closes every open report on it.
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
    const files = await takeDown(supabase, report.target_type, report.target_id);
    if (files === false) {
      console.error('resolveReport delete failed', { reportId: report.id });
      return fail('INTERNAL', 'Couldn’t remove it. Try again.');
    }
    if (files?.paths.length) {
      const { error } = await supabase.storage.from(files.bucket).remove(files.paths);
      // The thing itself is down. Its files are worth a line, so someone can remove them by hand.
      if (error) console.error('resolveReport: files left behind', { reportId: report.id });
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
