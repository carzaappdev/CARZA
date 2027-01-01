import { safeNextPath } from '@carza/shared';
import { FULL_EXPERIENCE } from './stage';

/**
 * The business areas: Dealer, Service and Parts. Each has a front door (`/login` and `/join`) that is
 * inside the area but open to signed-out visitors: it is where a business signs in, or creates an
 * account and applies. Signed-out visitors to anything else under an area are sent to that area's own
 * login rather than to the members' sign-in. (The business's workspace itself lives under /dealer for
 * every kind: the address predates the Service and Parts logins.)
 */
export const BUSINESS_AREAS = ['/dealer', '/service-shop', '/parts-shop'] as const;

const PROTECTED_PREFIXES = [
  '/account',
  ...BUSINESS_AREAS,
  '/messages',
  '/notifications',
  '/welcome',
];
// An invitation link: /dealer/invite/<64-character token>. It says who is inviting before asking the
// invited person to log in.
const DEALER_INVITATION = /^\/dealer\/invite\/[0-9a-f]{64}$/;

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
  ...BUSINESS_AREAS,
  '/account/listings',
  '/account/saved',
  '/account/test-drives',
  '/news',
  '/parts',
  '/builds',
  '/collections',
  '/account/collections',
  '/account/dealer-applications',
  '/account/shop-applications',
  '/account/email-log',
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
    // Exactly these pages (with or without a trailing slash), nothing beneath them.
    const path = pathname.replace(/\/$/, '');
    const area = BUSINESS_AREAS.find((a) => under(pathname, a));
    if (area && (path === `${area}/login` || path === `${area}/join`)) return null;
    if (DEALER_INVITATION.test(path)) return null;
    const signIn = area ? `${area}/login` : '/sign-in';
    return `${signIn}?next=${encodeURIComponent(safeNextPath(pathname + search))}`;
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
  '/.well-known',
  '/api',
  '/auth',
  '/sign-in',
  '/reset-password',
  '/update-password',
  '/privacy',
  '/terms',
  '/guidelines',
  '/image-removal',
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
