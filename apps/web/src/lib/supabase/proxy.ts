import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@carza/db';
import { clientEnv } from '@/env/client';
import { serverEnv } from '@/env/server';
import { SESSION_COOKIE_OPTIONS } from './cookie-options';
import { UNTIL_CLOSE_COOKIE, closedSinceSignIn } from '@/lib/keep-signed-in';
import { ZIP_COOKIE } from '@/lib/search';
import {
  COMING_SOON_PATH,
  comingSoonEnabled,
  hiddenForLaunch,
  openDuringComingSoon,
  routeRedirect,
} from '@/lib/route-guard';

/**
 * Refreshes the auth session cookie on every request and applies the signed-in route guard.
 * Follows Supabase's @supabase/ssr pattern: nothing may run between createServerClient and getClaims().
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  // Headers Supabase asks us to set alongside refreshed cookies (e.g. Cache-Control: no-store).
  let sessionHeaders: Record<string, string> = {};

  const supabase = createServerClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          sessionHeaders = headers;
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // Verifies the JWT (signature + expiry) and refreshes it if needed. Do not remove.
  const { data } = await supabase.auth.getClaims();
  let userId = data?.claims?.sub;

  // "Keep me signed in" was left unticked and the browser has been closed since: the session ends
  // here, before anything is shown. As with Sign out, the device forgets the choice and the ZIP code
  // picked on it, so whoever uses it next starts afresh (see keep-signed-in.ts).
  if (userId && closedSinceSignIn(request.cookies)) {
    await supabase.auth.signOut({ scope: 'local' });
    response.cookies.delete(UNTIL_CLOSE_COOKIE);
    response.cookies.delete(ZIP_COOKIE);
    userId = undefined;
  }
  const signedIn = Boolean(userId);

  /** Keeps any refreshed session cookies (and their cache headers) on a response other than `response`. */
  const withSession = (early: NextResponse) => {
    response.cookies.getAll().forEach((cookie) => early.cookies.set(cookie));
    Object.entries(sessionHeaders).forEach(([key, value]) => early.headers.set(key, value));
    return early;
  };

  const { pathname, search } = request.nextUrl;

  // Coming Soon mode: everyone but admins gets the Coming Soon screen at every app URL. A rewrite, not a
  // redirect, so the page is rendered on the server straight away (no flash of the app) and refreshes and
  // shared links keep their URL. Admins are recognised by the existing profiles.role, as everywhere else.
  if (comingSoonEnabled(serverEnv.COMING_SOON_ENABLED) && !openDuringComingSoon(pathname, search)) {
    let admin = false;
    if (userId) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', userId)
        .maybeSingle();
      admin = profile?.role === 'admin';
    }
    if (!admin)
      return withSession(NextResponse.rewrite(new URL(COMING_SOON_PATH, request.url), { request }));
  }

  // Switched-off areas render the normal 404 page. `_`-prefixed paths are never routable in the App Router.
  const hidden = hiddenForLaunch(pathname);
  const target = hidden ? null : routeRedirect(pathname, search, signedIn);
  const early = hidden
    ? NextResponse.rewrite(new URL('/_hidden', request.url), { request })
    : target
      ? NextResponse.redirect(new URL(target, request.url))
      : null;
  return early ? withSession(early) : response;
}
