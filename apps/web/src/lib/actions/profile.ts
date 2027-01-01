'use server';

import { revalidatePath } from 'next/cache';
import {
  chooseUsernameSchema,
  COVER_FRAME_DEFAULT,
  fail,
  ok,
  updateProfileSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { deleteFiles } from '@/lib/stored-files';
import { createClient } from '@/lib/supabase/server';

export async function updateProfile(input: unknown): Promise<ActionResult<{ username: string }>> {
  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      'VALIDATION',
      'Check the highlighted fields.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { displayName, username, bio, avatarPath, coverPath, coverFrame } = parsed.data;
  if ([avatarPath, coverPath].some((path) => path && !path.startsWith(`${user.id}/`)))
    return fail('FORBIDDEN', 'That photo isn’t yours.');

  const supabase = await createClient();
  const { data: before, error: readError } = await supabase
    .from('profiles')
    .select('avatar_path, cover_path')
    .eq('id', user.id)
    .single();
  // What is kept and what is cleared below depends on the profile as it stands.
  if (readError) {
    console.error('updateProfile: profile not read', { code: readError.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your profile. Try again.');
  }
  // How the banner sits in its frame. No banner, or a new picture that came without a framing: back
  // to centred. The same picture and no framing sent: what is saved stays.
  const frame =
    coverPath && coverFrame
      ? coverFrame
      : coverPath && coverPath === before.cover_path
        ? null
        : COVER_FRAME_DEFAULT;
  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName,
      username,
      bio: bio || null,
      avatar_path: avatarPath,
      cover_path: coverPath,
      ...(frame && { cover_x: frame.x, cover_y: frame.y, cover_zoom: frame.zoom }),
    })
    .eq('id', user.id);
  if (error) {
    if (error.code === '23505') {
      return fail('CONFLICT', 'That username is taken.', { username: ['That username is taken.'] });
    }
    console.error('updateProfile failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your profile. Try again.');
  }
  // Drop the pictures that were replaced or taken off, so they don't linger on the CDN.
  const replaced = [before.avatar_path, before.cover_path].filter(
    (path): path is string => !!path && path !== avatarPath && path !== coverPath,
  );
  await deleteFiles(supabase, 'avatars', replaced);
  revalidatePath('/', 'layout');
  return ok({ username });
}

/**
 * First-run setup: a member who joined without a username of their own (Google, or one that was taken
 * in the moment they asked for it) chooses one. Only their own profile is touched.
 */
export async function chooseUsername(input: unknown): Promise<ActionResult<{ username: string }>> {
  const parsed = chooseUsernameSchema.safeParse(input);
  if (!parsed.success)
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'Check that username.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { username } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from('profiles').update({ username }).eq('id', user.id);
  if (error) {
    // Someone has it, or Carza keeps it for itself: the database says both the same way.
    if (error.code === '23505') return fail('CONFLICT', 'That username is taken.');
    console.error('chooseUsername failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your username. Try again.');
  }
  // Kept with the account, so setup doesn't ask again (see the welcome page). Not worth failing the
  // choice over if it doesn't save: the username itself is already theirs.
  const kept = await supabase.auth.updateUser({ data: { username } });
  if (kept.error) console.error('chooseUsername: not kept with the account', { userId: user.id });
  revalidatePath('/', 'layout');
  return ok({ username });
}
