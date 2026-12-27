'use server';

import { revalidatePath } from 'next/cache';
import { getFeed, getPost, searchPeople, type FeedPage, type PostView } from '@carza/db';
import {
  createPostSchema,
  fail,
  feedCursorSchema,
  ok,
  peopleQuerySchema,
  postIdSchema,
  postPhotoPaths,
  setPostLikedSchema,
  type ActionResult,
  type ProfileBadge,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { deleteFiles } from '@/lib/stored-files';
import { createClient } from '@/lib/supabase/server';

/** Publishes a post or a reply and returns it, so lists can show it at once. Photos must already be uploaded. */
export async function createPost(input: unknown): Promise<ActionResult<PostView>> {
  const parsed = createPostSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That post isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to post.');

  const { body, photos, replyToId, eventId, reelId } = parsed.data;
  const supabase = await createClient();

  // Every photo must exist in the author's own folder (the database also checks the folder).
  const bucket = supabase.storage.from('post-photos');
  if (photos.some((p) => !p.path.startsWith(`${user.id}/`)))
    return fail('FORBIDDEN', 'That photo isn’t yours.');
  const found = await Promise.all(photos.map((p) => bucket.exists(p.path)));
  if (found.some((r) => !r.data))
    return fail('VALIDATION', 'A photo didn’t finish uploading. Try adding it again.');

  const { data, error } = await supabase
    .from('posts')
    .insert({ body, photos, reply_to_id: replyToId, event_id: eventId, reel_id: reelId })
    .select('id')
    .single();
  if (error) {
    if (error.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’re posting a lot. Take a breather and try again soon.');
    if (error.code === '23503') return fail('NOT_FOUND', 'That post was deleted.');
    console.error('createPost failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t post. Try again.');
  }
  // A new top-level post is added to the top of the feed on the client. Revalidating '/' here would
  // re-render the ranked feed, where a post with no likes yet sits far down, and the viewer's post would vanish.
  if (!reelId && (replyToId || eventId)) revalidatePath('/');
  if (replyToId) revalidatePath(`/p/${replyToId}`);
  if (eventId) revalidatePath(`/events/${eventId}`);
  const post = await getPost(supabase, data.id, user.id).catch(() => null);
  if (!post) return fail('INTERNAL', 'Posted, but couldn’t load it. Refresh to see it.');
  return ok(post);
}

/** Deletes the viewer's own post (RLS) and its photos. */
export async function deletePost(input: unknown): Promise<ActionResult<null>> {
  const parsed = postIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('posts')
    .delete()
    .eq('id', parsed.data.postId)
    .select('photos, reply_to_id, reel_id');
  if (error) {
    console.error('deletePost failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t delete the post. Try again.');
  }
  const deleted = data[0];
  if (!deleted) return fail('NOT_FOUND', 'That post is already gone.');

  await deleteFiles(supabase, 'post-photos', postPhotoPaths(deleted.photos));
  // A comment on a reel isn't in the feed, but can be deleted in a sheet over it: leave the feed be.
  if (!deleted.reel_id) revalidatePath('/');
  if (deleted.reply_to_id) revalidatePath(`/p/${deleted.reply_to_id}`);
  return ok(null);
}

export async function setPostLiked(input: unknown): Promise<ActionResult<{ liked: boolean }>> {
  const parsed = setPostLikedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to like posts.');

  const { postId, liked } = parsed.data;
  const supabase = await createClient();
  const { error } = liked
    ? await supabase
        .from('post_likes')
        .upsert({ post_id: postId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true })
    : await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', user.id);
  if (error) {
    if (error.code === 'CZ429') return fail('RATE_LIMITED', 'Slow down a little and try again.');
    if (error.code === '23503') return fail('NOT_FOUND', 'That post was deleted.');
    console.error('setPostLiked failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update your like. Try again.');
  }
  return ok({ liked });
}

/** The next page of a feed, for infinite scroll. */
export async function loadFeedPage(input: unknown): Promise<ActionResult<FeedPage>> {
  const parsed = feedCursorSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  try {
    return ok(await getFeed(await createClient(), parsed.data, user?.id ?? null, FULL_EXPERIENCE));
  } catch (e) {
    console.error('loadFeedPage failed', { error: (e as { code?: string }).code });
    return fail('INTERNAL', 'Couldn’t load more posts.');
  }
}

/** Up to 6 people for @mention suggestions while writing. */
export async function suggestMentions(input: unknown): Promise<ActionResult<MentionSuggestion[]>> {
  const parsed = peopleQuerySchema.safeParse(input);
  if (!parsed.success || parsed.data.length < 1) return ok([]);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  try {
    const people = await searchPeople(await createClient(), parsed.data, 6);
    return ok(
      people.map((p) => ({
        username: p.username,
        displayName: p.display_name,
        avatarPath: p.avatar_path,
        badge: p.badge,
      })),
    );
  } catch {
    return ok([]);
  }
}

export type MentionSuggestion = {
  username: string;
  displayName: string;
  avatarPath: string | null;
  badge: ProfileBadge | null;
};
