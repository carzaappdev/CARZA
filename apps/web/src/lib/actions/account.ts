'use server';

import { redirect } from 'next/navigation';
import {
  deleteAccountSchema,
  deleteConfirmationMatches,
  fail,
  type ActionResult,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { forgetPickedZip } from '@/lib/near';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** Buckets where a user's files live under `{user_id}/`. */
const USER_BUCKETS = ['avatars', 'post-photos', 'reels'] as const;

type Store = ReturnType<NonNullable<ReturnType<typeof createAdminClient>>['storage']['from']>;

/** Removes every file in a folder. Bounded: at most 5,000 files, so a stuck listing can't spin forever. */
async function emptyFolder(store: Store, folder: string) {
  for (let page = 0; page < 50; page++) {
    const { data: files, error: listError } = await store.list(folder, { limit: 100 });
    if (listError || !files.length) return true;
    const { error } = await store.remove(files.map((f) => `${folder}/${f.name}`));
    if (error) return false;
  }
  return true;
}

/** Permanently deletes the signed-in user's account, files and everything they posted. */
export async function deleteAccount(input: unknown): Promise<ActionResult<never>> {
  const parsed = deleteAccountSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('username')
    .eq('id', user.id)
    .single();
  if (!profile || !deleteConfirmationMatches(parsed.data.confirm, profile.username)) {
    return fail('VALIDATION', 'Type your username to confirm.', {
      confirm: ['That doesn’t match your username.'],
    });
  }

  // Cars they listed themselves keep their photos under the listing's id, not the member's: note
  // which, while the listings are still there to ask about.
  const { data: listings } = await supabase
    .from('listings')
    .select('id')
    .eq('seller_user_id', user.id);

  // The account goes first, so a failure here never leaves someone with their photos gone but their
  // account still there.
  const { error } = await supabase.rpc('delete_my_account');
  if (error) {
    console.error('deleteAccount failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t delete your account. Try again.');
  }

  // Then their files. The user no longer exists to prove ownership, so this needs the secret key.
  const admin = createAdminClient();
  if (!admin) console.error('deleteAccount: no secret key, files left behind', { userId: user.id });
  else {
    const folders = [
      ...USER_BUCKETS.map((bucket) => ({ bucket, folder: user.id })),
      ...(listings ?? []).map(({ id }) => ({ bucket: 'listing-photos' as const, folder: id })),
    ];
    for (const { bucket, folder } of folders) {
      if (!(await emptyFolder(admin.storage.from(bucket), folder)))
        console.error('deleteAccount: file cleanup failed', { bucket, userId: user.id });
    }
  }
  await supabase.auth.signOut({ scope: 'local' });
  await forgetPickedZip();
  redirect('/');
}

/** Signs this account out on every device, including this one. */
export async function signOutEverywhere() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'global' });
  await forgetPickedZip();
  redirect('/sign-in');
}
