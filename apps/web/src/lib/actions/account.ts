'use server';

import { redirect } from 'next/navigation';
import {
  deleteAccountSchema,
  deleteConfirmationMatches,
  fail,
  VEHICLE_MODEL,
  type ActionResult,
} from '@carza/shared';
import type { TypedClient } from '@carza/db';
import { removePushSubscriptionsExcept } from '@/lib/actions/push';
import { forgetSignInChoice, getUser } from '@/lib/auth';
import { forgetPickedZip } from '@/lib/near';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Buckets where a user's files live under `{user_id}/`. The last holds the 3D models Carza attached
 * to a Creator's collection vehicles: theirs to lose with the account, though never theirs to upload.
 */
const USER_BUCKETS = ['avatars', 'post-photos', 'reels', VEHICLE_MODEL.bucket] as const;

/**
 * Removes every file in a folder (ours are flat: `{id}/{file}`). False if any of it could not be
 * listed or removed. Bounded: at most 5,000 files, so a stuck listing can't spin forever.
 */
async function emptyFolder(admin: TypedClient, bucket: string, folder: string) {
  const store = admin.storage.from(bucket);
  for (let page = 0; page < 50; page++) {
    const { data: files, error: listError } = await store.list(folder, { limit: 100 });
    if (listError) return false;
    if (!files.length) return true;
    const { error } = await store.remove(files.map((f) => `${folder}/${f.name}`));
    if (error) return false;
  }
  return false;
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
  const { data: listings, error: listingsError } = await supabase
    .from('listings')
    .select('id')
    .eq('seller_user_id', user.id);
  // Without the list their photos could not be found afterwards: better not to start.
  if (listingsError) {
    console.error('deleteAccount: listings unreadable', {
      code: listingsError.code,
      userId: user.id,
    });
    return fail('INTERNAL', 'Couldn’t delete your account. Try again.');
  }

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
      ...listings.map(({ id }) => ({ bucket: 'listing-photos' as const, folder: id })),
    ];
    for (const { bucket, folder } of folders) {
      if (!(await emptyFolder(admin, bucket, folder)))
        console.error('deleteAccount: file cleanup failed', { bucket, userId: user.id });
    }
  }
  await supabase.auth.signOut({ scope: 'local' });
  await forgetPickedZip();
  await forgetSignInChoice();
  redirect('/');
}

/** Signs this account out on every device, including this one, and stops the alerts on all of them. */
export async function signOutEverywhere() {
  const supabase = await createClient();
  await removePushSubscriptionsExcept(null);
  await supabase.auth.signOut({ scope: 'global' });
  await forgetPickedZip();
  await forgetSignInChoice();
  redirect('/sign-in');
}
