'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDealerMembership } from '@/lib/auth';
import { DEALER_DOOR_COOKIE } from '@/lib/route-guard';
import { SESSION_COOKIE_OPTIONS } from '@/lib/supabase/cookie-options';

/** A year: the mark is dropped at sign-out, so this only has to outlast a long login. */
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * Marks this browser as working in Dealer Tools for `dealershipId`, so Marketplace, Community and News
 * keep the dealer login's tabs (lib/dealer-door). The dealer area calls it as it opens. Only a member
 * of that dealership, approved by Carza, gets the mark (getDealerMembership refuses anything that is
 * not an id, too), and the mark opens nothing by itself.
 */
export async function enterDealerTools(dealershipId: string) {
  const membership = await getDealerMembership(dealershipId);
  if (!membership) return;
  (await cookies()).set(DEALER_DOOR_COOKIE, membership.dealership.id, {
    ...SESSION_COOKIE_OPTIONS,
    httpOnly: true,
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  });
}

/** The way out of the dealer login: back to the members' app, still signed in. */
export async function exitDealerTools() {
  (await cookies()).delete(DEALER_DOOR_COOKIE);
  redirect('/');
}
