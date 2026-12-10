'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { dealershipIdSchema } from '@carza/shared';
import { getDealerMembership } from '@/lib/auth';
import { DEALER_DOOR_COOKIE, DEALER_DOOR_OPTIONS, newDealerDoorMark } from '@/lib/dealer-door';

/** A year. The mark dies with its login anyway (lib/dealer-door), so this only has to outlast one. */
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * Marks this browser as working in Dealer Tools for a dealership, so Marketplace, Community and News
 * keep the dealer login's tabs. The dealer area calls it as it opens. Only a member of that dealership,
 * approved by Carza, gets the mark (getDealerMembership verifies who is asking), and the mark opens
 * nothing by itself.
 */
export async function enterDealerTools(input: unknown) {
  const dealershipId = dealershipIdSchema.safeParse(input);
  if (!dealershipId.success) return;
  const membership = await getDealerMembership(dealershipId.data);
  const mark = membership ? await newDealerDoorMark(membership.dealership.id) : null;
  if (!mark) return;
  (await cookies()).set(DEALER_DOOR_COOKIE, mark, {
    ...DEALER_DOOR_OPTIONS,
    maxAge: MAX_AGE_SECONDS,
  });
}

/**
 * The way out of the dealer login: back to the members' app, still signed in. Nobody is verified here
 * on purpose: it only forgets this browser's own mark, as signing out forgets its own session.
 */
export async function exitDealerTools() {
  // Overwritten rather than deleted: a `__Host-` cookie can only be changed by a Secure one.
  (await cookies()).set(DEALER_DOOR_COOKIE, '', { ...DEALER_DOOR_OPTIONS, maxAge: 0 });
  redirect('/');
}
