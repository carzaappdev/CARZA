'use server';

import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { emailOtpTypeSchema, safeNextPath } from '@carza/shared';
import { previewSampleMember } from '@/env/schema';
import { serverEnv } from '@/env/server';
import { getUser } from '@/lib/auth';
import { forgetPickedZip } from '@/lib/near';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** Signs out THIS device only, and forgets the ZIP code picked on it. */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  await forgetPickedZip();
  redirect('/');
}

/**
 * Consumes an email link (confirm sign-up, password recovery, email change). Runs only from the
 * "Continue" button (a same-origin POST, Origin-checked by Next): a plain GET of the link never signs
 * anyone in. That blocks login CSRF (an attacker mailing you THEIR link) and email scanners burning tokens.
 */
export async function confirmEmailLink(formData: FormData) {
  const tokenHash = formData.get('token_hash');
  const type = emailOtpTypeSchema.safeParse(formData.get('type'));
  const nextRaw = formData.get('next');
  const next = safeNextPath(
    typeof nextRaw === 'string' ? nextRaw : null,
    type.data === 'recovery' ? '/update-password' : '/',
  );

  if (typeof tokenHash === 'string' && tokenHash && type.success) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: type.data, token_hash: tokenHash });
    // `next` is a validated same-origin path (safeNextPath).
    if (!error) redirect(next as Route);
  }
  redirect('/sign-in?error=link_invalid');
}

/**
 * "Continue as sample member" on a preview's welcome screen: signs this browser in as the preview's
 * sample account, with no password and no email (previewSampleMember says where that is allowed;
 * there is no user to check, as with any sign-in, and someone signed in already is left as they are).
 * The secret key makes a one-time token for that account and it is used at once, here. A recovery
 * token, not a magic link: for an address with no account a magic link would quietly create one, a
 * recovery token is refused. And only an account Carza marked as a preview's sample: app_metadata
 * needs the secret key to change, and the live database has no such account, whatever the settings.
 * Everyone who taps shares the account (and its recovery session lets them change its password):
 * it holds nothing real.
 */
export async function continueAsSampleMember() {
  const email = previewSampleMember(serverEnv);
  const admin = createAdminClient();
  if (!email || !admin || (await getUser())) redirect('/');
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
  const sample = !error && data.user.app_metadata.preview_sample === true;
  if (sample) {
    const supabase = await createClient();
    const { error: failed } = await supabase.auth.verifyOtp({
      type: 'recovery',
      token_hash: data.properties.hashed_token,
    });
    if (!failed) redirect('/');
    console.error('continueAsSampleMember failed', { code: failed.code });
  } else console.error('continueAsSampleMember refused', { code: error?.code ?? 'not_marked' });
  redirect('/sign-in?error=sample_failed');
}
