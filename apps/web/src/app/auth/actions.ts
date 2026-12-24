'use server';

import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { emailOtpTypeSchema, safeNextPath } from '@carza/shared';
import { forgetSignInChoice } from '@/lib/auth';
import { forgetPickedZip } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';

/** Signs out THIS device only, and forgets the ZIP code and the "Keep me signed in" choice on it. */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  await forgetPickedZip();
  await forgetSignInChoice();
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
    if (error.code === 'user_banned') redirect('/sign-in?error=user_banned');
  }
  redirect('/sign-in?error=link_invalid');
}
