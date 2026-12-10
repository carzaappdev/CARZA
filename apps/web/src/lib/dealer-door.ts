import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { dealerDoorMark, markedDealership } from '@carza/shared';
import { getBusinessMembership } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

// The business login's mark: a cookie saying this browser is working in a business's tools (Dealer
// Tools, Service Tools), for which business, in which login. With it, Marketplace, Community and News
// show that login's tabs (its tools, Marketplace, Community, News) rather than the members' six.
//
// Set when the tools open (lib/actions/dealer-door) and dropped by their Exit. Signing out, or in
// again through any door, leaves an old mark meaning nothing: it names the login it was set in. It is
// not a permission either. It is only believed for a member of that business, approved by Carza for
// at least one kind, checked here on every request, and every business page and action still checks
// for itself.

/** `__Host-`: only this site can set it, never a neighbouring address. */
export const DEALER_DOOR_COOKIE = '__Host-carza_dealer';
export const DEALER_DOOR_OPTIONS = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
} as const;

/** This login's own id, from the session token once its signature has been checked. */
const loginId = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id: unknown = data?.claims.session_id;
  return typeof id === 'string' ? id : null;
});

/** A mark for `dealershipId` in this login, or null when nobody is signed in. */
export async function newDealerDoorMark(dealershipId: string) {
  const login = await loginId();
  return login ? dealerDoorMark(dealershipId, login) : null;
}

/** The dealership this browser's mark names, if it was set in this login. Says nothing of membership. */
export const markedDealershipId = cache(async () => {
  const mark = (await cookies()).get(DEALER_DOOR_COOKIE)?.value;
  return mark ? markedDealership(mark, await loginId()) : null;
});

/**
 * The business the signed-in person is working in, when they are in a business login, and what its
 * tools are called: the app then shows that login's tabs. Null for everyone else, and null if anything
 * goes wrong: the tabs are a convenience, never a reason to fail a page. Cached per request.
 */
export const getDealerDoor = cache(async () => {
  if (!FULL_EXPERIENCE) return null;
  try {
    const marked = await markedDealershipId();
    const membership = marked ? await getBusinessMembership(marked) : null;
    return membership ? { id: membership.dealership.id, tools: membership.tools } : null;
  } catch {
    return null;
  }
});
