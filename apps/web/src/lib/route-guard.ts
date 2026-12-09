import { safeNextPath } from '@carza/shared';

const PROTECTED_PREFIXES = ['/account', '/dealer', '/messages', '/notifications', '/welcome'];

/**
 * The launch app is Feed, Reels and Events only. The marketplace, selling and dealer areas stay in the
 * codebase but answer 404 until they're switched back on by removing them from this list.
 */
const HIDDEN_FOR_LAUNCH = [
  '/search',
  '/listings',
  '/dealers',
  '/dealer',
  '/account/listings',
  '/account/saved',
  '/account/test-drives',
];

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Whether `pathname` belongs to an area that's switched off for launch. */
export function hiddenForLaunch(pathname: string) {
  return HIDDEN_FOR_LAUNCH.some((p) => under(pathname, p));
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

/**
 * Coming Soon mode. With COMING_SOON_ENABLED=true (server env var, read on every request), everyone except
 * admins sees the Coming Soon screen at every URL. Nothing else changes: sessions, data and features stay
 * as they are, and setting it back to false (or removing it) restores the app.
 */
export const comingSoonEnabled = (value: string | undefined) => value === 'true';

/** Where the gate sends people. The page answers 404 when the mode is off. */
export const COMING_SOON_PATH = '/coming-soon';

/**
 * What stays reachable while Coming Soon is on: the screen itself, the waitlist endpoint and other API
 * routes (each checks its own caller), legal pages, sign-in and its email-link callbacks (so admins can
 * still sign in with their normal account), and the files browsers and the PWA fetch on their own.
 */
const OPEN_DURING_COMING_SOON = [
  COMING_SOON_PATH,
  '/api',
  '/auth',
  '/sign-in',
  '/reset-password',
  '/update-password',
  '/privacy',
  '/terms',
  '/guidelines',
  '/support',
  '/offline',
  '/brand',
  '/icons',
  // Coastal Drive: the page checks its own play pass; its assets are plain static files.
  '/play',
  '/coastal-drive-assets',
];
const OPEN_FILES = /^\/(sw\.js|manifest\.webmanifest|robots\.txt|sitemap\.xml|favicon\.ico)$/;
// Metadata images get a hash suffix (/icon.png?…, /opengraph-image-abc123).
const OPEN_IMAGES = /^\/(icon|apple-icon|opengraph-image|twitter-image)[\w.-]*$/;

/** Whether `pathname` stays open while Coming Soon is on (for everyone, not just admins). */
export function openDuringComingSoon(pathname: string, search = '') {
  // An auth code that fell back to the home page is still a sign-in; routeRedirect forwards it.
  if (pathname === '/' && new URLSearchParams(search).has('code')) return true;
  return (
    OPEN_DURING_COMING_SOON.some((p) => under(pathname, p)) ||
    OPEN_FILES.test(pathname) ||
    OPEN_IMAGES.test(pathname)
  );
}
