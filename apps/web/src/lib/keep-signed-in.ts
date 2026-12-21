import { SESSION_COOKIE_OPTIONS } from './supabase/cookie-options';

/**
 * "Keep me signed in" on the sign-in pages (Mahdy, 2026-12-21): ticked by default, which is how every
 * session already worked; left unticked, the member is signed out once the browser (or the Carza app on
 * the home screen) has been closed. Two cookies carry the choice. UNTIL_CLOSE lasts as long as the
 * session's own cookies and says the member chose this; BROWSER_OPEN has no expiry, so the browser drops
 * it when it closes. Signed in with the first and without the second means the browser has been closed
 * since: the proxy ends the session there, before anything is shown.
 */
export const UNTIL_CLOSE_COOKIE = 'carza_until_close';
export const BROWSER_OPEN_COOKIE = 'carza_browser_open';

// As long as the session's own cookies (@supabase/ssr keeps them 400 days).
const UNTIL_CLOSE_MAX_AGE = 400 * 24 * 60 * 60;

/** True when the member chose to be signed out when the browser closes, and it has closed since. */
export function closedSinceSignIn(cookies: { has(name: string): boolean }) {
  return cookies.has(UNTIL_CLOSE_COOKIE) && !cookies.has(BROWSER_OPEN_COOKIE);
}

/** Notes the choice in the browser, just before signing in (by password, Google or Apple). */
export function rememberChoice(keep: boolean) {
  const secure = SESSION_COOKIE_OPTIONS.secure ? '; secure' : '';
  const write = (name: string, value: string, maxAge?: number) => {
    const age = maxAge === undefined ? '' : `; max-age=${maxAge}`;
    document.cookie = `${name}=${value}; path=/${age}; samesite=lax${secure}`;
  };
  if (keep) {
    write(UNTIL_CLOSE_COOKIE, '', 0);
    write(BROWSER_OPEN_COOKIE, '', 0);
  } else {
    write(UNTIL_CLOSE_COOKIE, '1', UNTIL_CLOSE_MAX_AGE);
    write(BROWSER_OPEN_COOKIE, '1');
  }
}
