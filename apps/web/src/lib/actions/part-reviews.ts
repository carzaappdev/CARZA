'use server';

import { fail, ok, partReviewIdSchema, partReviewSchema, type ActionResult } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/**
 * Saves the signed-in member's review of a catalog part: a new one, or a change to the one they
 * have (a member has one review per part). The database decides whose review it is and who may
 * review what: not a part Carza sells before it is on sale, not Carza's own accounts, and not the
 * team of a business that sells the part. Its words for those are passed on as they are. The
 * screen that called refreshes itself (the part's page is never cached).
 */
export async function savePartReview(input: unknown): Promise<ActionResult<null>> {
  const parsed = partReviewSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That review isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to write a review.');

  const { partId, rating, body } = parsed.data;
  const supabase = await createClient();
  // A change first; a new review if there was none. (Not one upsert: a member may only ever write
  // the stars and the comment of a row, never whose it is or which part it is about.)
  const changed = await supabase
    .from('part_reviews')
    .update({ rating, body })
    .eq('part_id', partId)
    .eq('author_id', user.id)
    .select('id');
  const result =
    changed.error || changed.data.length
      ? changed
      : await supabase.from('part_reviews').insert({ part_id: partId, rating, body }).select('id');
  if (result.error || !result.data.length) {
    const code = result.error?.code;
    if (code === '22023')
      return fail('FORBIDDEN', result.error?.message ?? 'You can’t review this part.');
    if (code === '22001') return fail('VALIDATION', 'Keep your review under 1,000 characters.');
    if (code === '23503') return fail('NOT_FOUND', 'That part isn’t in the catalog any more.');
    // Two saves at once from the same member: the other one is in.
    if (code === '23505')
      return fail('CONFLICT', 'Your review was just saved from somewhere else. Reload to see it.');
    if (code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve written a lot of reviews. Try again in a while.');
    console.error('savePartReview failed', { code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your review. Try again.');
  }
  return ok(null);
}

/**
 * Deletes the member's own review. RLS is what decides: a review that is someone else's, or already
 * gone, deletes nothing. (Carza takes a review down from the report on it: see moderation.)
 */
export async function deletePartReview(input: unknown): Promise<ActionResult<null>> {
  const parsed = partReviewIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { data, error } = await (
    await createClient()
  )
    .from('part_reviews')
    .delete()
    .eq('id', parsed.data.reviewId)
    .select('id');
  if (error) {
    console.error('deletePartReview failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t delete the review. Try again.');
  }
  if (!data.length) return fail('NOT_FOUND', 'That review is gone.');
  return ok(null);
}
