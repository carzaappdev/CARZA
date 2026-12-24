import { combineChunks, createServerClient, stringFromBase64URL } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@carza/db';
import { clientEnv } from '@/env/client';
import { serverEnv } from '@/env/server';
import { SESSION_COOKIE_OPTIONS, sessionCookies } from './cookie-options';
import { fetchAgain } from './fetch';
import {
  PENDING_COOKIE,
  UNTIL_CLOSE_COOKIE,
  UNTIL_CLOSE_MAX_AGE,
  verdict,
} from '@/lib/keep-signed-in';
import { ZIP_COOKIE } from '@/lib/search';
import {
  COMING_SOON_PATH,
  comingSoonEnabled,
  hiddenForLaunch,
  openDuringComingSoon,
  routeRedirect,
} from '@/lib/route-guard';

/**
 * The id of the session in this browser's cookies, by the cookies' own word. It says which session a
 * "Keep me signed in" choice belongs to when the check gets no answer, and proves nothing about who asks.
 */
async function heldSessionId(jar: NextRequest['cookies']) {
  const [held] = sessionCookies(jar);
  if (!held) return undefined;
  const key = held.replace(/\.\d+$/, '');
  const session = await combineChunks(key, (name) => jar.get(name)?.value);
  const decode = (part = '') => JSON.parse(stringFromBase64URL(part)) as Record<string, string>;
  try {
    const { access_token } = decode(session?.replace('base64-', ''));
    return decode(access_token?.split('.')[1]).session_id;
  } catch {
    return undefined; // Not a session: Supabase can't read it either.
  }
}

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
      global: { fetch: fetchAgain },
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          // Kept across calls: a refresh followed by a sign-out must not lose the refresh's no-store.
          sessionHeaders = { ...sessionHeaders, ...headers };
          Object.entries(sessionHeaders).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    },
  );

  // Verifies the JWT (signature + expiry) and refreshes it if needed. Do not remove.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  let userId = claims?.sub;

  // "Keep me signed in" (see keep-signed-in.ts). A choice just made is tied to this session, once it has
  // been checked, and one left from another session is dropped. An unticked session whose browser has been
  // closed, or whose 24 hours are up, ends here, before anything is shown; as with Sign out, the device
  // then forgets the choice and the ZIP code picked on it, so whoever uses it next starts afresh. It ends
  // even if the check got no answer: the page makes one of its own, and that one might get through.
  const sessionId = claims?.session_id ?? (await heldSessionId(request.cookies));
  const choice = verdict(request.cookies, sessionId, Math.floor(Date.now() / 1000));
  if (choice.kind === 'bind' && claims) {
    response.cookies.set(UNTIL_CLOSE_COOKIE, choice.value, {
      ...SESSION_COOKIE_OPTIONS,
      httpOnly: true,
      path: '/',
      maxAge: UNTIL_CLOSE_MAX_AGE,
    });
    response.cookies.delete(PENDING_COOKIE);
  } else if (choice.kind === 'forget') {
    response.cookies.delete(UNTIL_CLOSE_COOKIE);
  } else if (choice.kind === 'end') {
    await supabase.auth.signOut({ scope: 'local' });
    // Supabase keeps the cookies of a session it can't renew.
    const left = sessionCookies(request.cookies);
    if (left.length) {
      request.cookies.delete(left);
      response = NextResponse.next({ request });
    }
    for (const name of [...left, UNTIL_CLOSE_COOKIE, PENDING_COOKIE, ZIP_COOKIE])
      response.cookies.delete(name);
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
  // A button on a page left open (a POST) isn't sent to the sign-in page, which can't run its action and
  // would only fail it: every action checks who is asking, and says to sign in.
  const mayPass = signedIn || request.method === 'POST';
  const target = hidden ? null : routeRedirect(pathname, search, mayPass);
  const early = hidden
    ? NextResponse.rewrite(new URL('/_hidden', request.url), { request })
    : target
      ? NextResponse.redirect(new URL(target, request.url))
      : null;
  return early ? withSession(early) : response;
}
