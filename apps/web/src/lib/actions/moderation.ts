'use server';

import { revalidatePath } from 'next/cache';
import {
  fail,
  listingIdSchema,
  ok,
  postPhotoPaths,
  resolveReportSchema,
  setCreatorSchema,
  setFeaturedSchema,
  setSuspendedSchema,
  setVerifiedSchema,
  type ActionResult,
} from '@carza/shared';
import type { TypedClient } from '@carza/db';
import { getUser, isAdmin } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

type Files = { bucket: 'post-photos' | 'reels'; paths: string[] };

/**
 * Deletes a reported post, reel, event or part review (RLS lets admins) and answers with the files
 * it had: none for a review, which is only words. Null as well for anything else a report can be
 * about, where nothing is deleted. `'failed'` if the delete was refused.
 *
 * A delete reaches only the rows its caller can read, so each of these tables lets Carza's admins
 * read every row, whoever has blocked whom ("Carza reads every ..."). With that, a delete that
 * finds nothing means the thing was already gone, and the report is rightly closed.
 */
async function takeDown(
  supabase: TypedClient,
  type: string,
  id: string,
): Promise<Files | null | 'failed'> {
  if (type === 'post') {
    const { data, error } = await supabase.from('posts').delete().eq('id', id).select('photos');
    if (error) return 'failed';
    return { bucket: 'post-photos', paths: data.flatMap((p) => postPhotoPaths(p.photos)) };
  }
  if (type === 'reel') {
    const { data, error } = await supabase
      .from('reels')
      .delete()
      .eq('id', id)
      .select('video_path, poster_path');
    if (error) return 'failed';
    return { bucket: 'reels', paths: data.flatMap((r) => [r.video_path, r.poster_path]) };
  }
  if (type === 'event') {
    const { data, error } = await supabase
      .from('events')
      .delete()
      .eq('id', id)
      .select('cover_path');
    if (error) return 'failed';
    return {
      bucket: 'post-photos',
      paths: data.flatMap((e) => (e.cover_path ? [e.cover_path] : [])),
    };
  }
  if (type === 'part_review') {
    const { error } = await supabase.from('part_reviews').delete().eq('id', id);
    if (error) return 'failed';
  }
  return null;
}

/**
 * Moves the files of something Carza took down out of the public bucket into the private one, under
 * the report's id: out of anyone's reach, and kept in case they are evidence. With the server's own
 * key, because the files are in the member's folder and no session has a right over them. Answers
 * with the files that did not move (all of them where the key isn't configured).
 */
async function hold(reportId: string, { bucket, paths }: Files) {
  const admin = createAdminClient();
  if (!admin) return paths;
  const moves = await Promise.all(
    paths.map((path) =>
      admin.storage
        .from(bucket)
        .move(path, `${reportId}/${bucket}/${path}`, { destinationBucket: 'removed-content' }),
    ),
  );
  return paths.filter((_, i) => moves[i]?.error);
}

/**
 * Admins only. "remove" deletes the reported post, reel, event or part review and moves its photos
 * and video out of public reach (a thing taken down must not stay reachable by its address), then
 * resolves every open report on it; "dismiss" closes every open report on it. (Replies and comments that go with a
 * removed post, reel or event are other members' posts: their own photos are not moved.)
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
    if (files === 'failed') {
      console.error('resolveReport delete failed', { reportId: report.id });
      return fail('INTERNAL', 'Couldn’t remove it. Try again.');
    }
    // The thing itself is down either way. A file still in public is worth a line that says which
    // (a path is ids only), so someone can move it by hand.
    const left = files ? await hold(report.id, files) : [];
    if (left.length)
      console.error('resolveReport: files left in public', {
        reportId: report.id,
        bucket: files?.bucket,
        paths: left,
      });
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
 * Admins only: suspend a member, or lift it. They are signed out everywhere and can't sign in, and only
 * Carza's admins still see them and what they made. The database does all of it, and checks the role
 * too.
 */
export async function setSuspended(input: unknown): Promise<ActionResult<null>> {
  const parsed = setSuspendedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, reason } = parsed.data;
  const supabase = await createClient();
  const { error } = reason
    ? await supabase.rpc('suspend_member', { p_user_id: userId, p_reason: reason })
    : await supabase.rpc('lift_suspension', { p_user_id: userId });
  if (error) {
    // P0001: what the database says is for the admin to read (Carza's own accounts can't be suspended).
    if (error.code === 'P0001') return fail('FORBIDDEN', error.message);
    console.error('setSuspended failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  // They, and what they made, are on every screen, not only their profile.
  revalidatePath('/', 'layout');
  return ok(null);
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
