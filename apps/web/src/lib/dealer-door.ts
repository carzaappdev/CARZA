import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { getDealerMembership } from '@/lib/auth';
import { DEALER_DOOR_COOKIE } from '@/lib/route-guard';
import { FULL_EXPERIENCE } from '@/lib/stage';

/**
 * The dealership this browser is working in, when the signed-in person came in through Dealer Tools:
 * the app then shows the dealer login's tabs (Dealer Tools, Marketplace, Community, News) rather than
 * the members' six. Null for everyone else.
 *
 * The mark is set when Dealer Tools open (lib/actions/dealer-door) and dropped by its Exit or by signing
 * out. It is only believed for a member of that dealership, approved by Carza, checked here on every
 * request: a stale or made-up mark shows nothing. Cached per request.
 */
export const getDealerDoor = cache(async () => {
  if (!FULL_EXPERIENCE) return null;
  const marked = (await cookies()).get(DEALER_DOOR_COOKIE)?.value;
  if (!marked) return null;
  const membership = await getDealerMembership(marked);
  return membership ? { id: membership.dealership.id } : null;
});
