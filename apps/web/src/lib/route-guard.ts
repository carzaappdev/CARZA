import { safeNextPath } from '@carza/shared';
import { FULL_EXPERIENCE } from './stage';

const PROTECTED_PREFIXES = ['/account', '/dealer', '/messages', '/notifications', '/welcome'];

/**
 * The launch app is Feed, Reels, Events and Garage only. Everything listed here (the marketplace, selling,
 * the dealer area, News, Parts & Services, Creator collections) answers 404 in production. Preview and
 * local builds that set the full-experience flag (see ./stage) serve them, so they can be built without
 * being launched.
 */
const HIDDEN_FOR_LAUNCH = [
  '/search',
  '/listings',
  '/dealers',
  '/dealer',
  '/account/listings',
  '/account/saved',
  '/account/test-drives',
  '/news',
  '/parts',
  '/builds',
  '/collections',
  '/account/collections',
];

// Letters, digits and - . _ ~ never need percent-encoding, so `/%73earch` and `/search` are one address.
// The host's router agrees, but the checks below compare text, and the host then fails outright on the
// encoded spelling. Nothing else is decoded: `%2F`, `%20` or `%C3%A9` do not mean what they decode to.
const ENCODED_PLAIN = /%(?:3[0-9]|4[1-9A-F]|5[0-9A]|6[1-9A-F]|7[0-9A]|2[DE]|5F|7E)/gi;

/** `pathname` with needlessly percent-encoded letters, digits and - . _ ~ spelled out. */
export function canonicalPath(pathname: string) {
  return pathname.replace(ENCODED_PLAIN, (hex) => String.fromCharCode(parseInt(hex.slice(1), 16)));
}

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Whether `pathname` belongs to an area that's switched off for launch. */
export function hiddenForLaunch(pathname: string, fullExperience = FULL_EXPERIENCE) {
  return !fullExperience && HIDDEN_FOR_LAUNCH.some((p) => under(pathname, p));
}

/**
 * Where (if anywhere) to send a signed-out request. Only ever redirects TO sign-in, never away from it:
 * the proxy's local JWT check can disagree with the Auth server (e.g. a session revoked on another
 * device), so bouncing "signed-in" users off /sign-in here would loop. Pages do that check server-side
 * with getUser() instead. Role/membership checks happen in layouts and actions, not here.
 */
export function routeRedirect(pathname: string, search: string, signedIn: boolean): string | null {
  // A PKCE code on the home page means Supabase fell back to the Site URL (redirect not allow-listed):
  // finish the sign-in at the callback instead of dropping it.
  if (pathname === '/' && new URLSearchParams(search).has('code')) return `/auth/callback${search}`;
  if (!signedIn && PROTECTED_PREFIXES.some((p) => under(pathname, p))) {
    return `/sign-in?next=${encodeURIComponent(safeNextPath(pathname + search))}`;
  }
  return null;
}
