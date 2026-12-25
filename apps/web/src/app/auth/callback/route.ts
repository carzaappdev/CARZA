import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@carza/shared';
import { LEGAL_VERSION } from '@/components/legal/legal';
import { createClient } from '@/lib/supabase/server';

/** Someone who comes back from Google or Apple with an account this new has just joined with it. */
const JUST_JOINED_MS = 5 * 60_000;

/** OAuth (PKCE) return: exchange the code for a session, then go to the validated `next` path. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const next = safeNextPath(searchParams.get('next'));

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // The buttons say that joining with them is agreeing to our Terms. (With an email the form sends it.)
      if (Date.now() - Date.parse(data.user.created_at) < JUST_JOINED_MS) {
        const { error: unrecorded } = await supabase
          .from('legal_agreements')
          .upsert({ version: LEGAL_VERSION }, { ignoreDuplicates: true });
        if (unrecorded)
          console.error('Agreement not recorded', { userId: data.user.id, code: unrecorded.code });
      }
      return NextResponse.redirect(new URL(next, request.url));
    }
  }
  // Provider errors (e.g. the user cancelled) and bad codes all land here, with fixed copy only.
  // Email links opened in another browser can't finish here (no PKCE verifier), but Supabase has
  // already confirmed the address by then, so tell people to sign in instead of blaming a provider.
  const from = searchParams.get('from');
  const error =
    searchParams.get('error_code') === 'user_banned' // Suspended by Carza, and told so.
      ? 'user_banned'
      : from === 'signup'
        ? 'email_confirmed'
        : from === 'recovery'
          ? 'link_invalid'
          : 'oauth_failed';
  return NextResponse.redirect(
    new URL(`/sign-in?error=${error}&next=${encodeURIComponent(next)}`, request.url),
  );
}
