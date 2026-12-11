import { z } from 'zod';
import type { DealerRole, VerificationStatus } from '../constants/enums';
import type { DealerReviewAction } from '../schemas/dealer';

export type DealerMembership = {
  dealershipId: string;
  name: string;
  role: DealerRole;
  status: VerificationStatus;
};

/**
 * Where Dealer Login leads once someone has signed in. Worked out on the server from what the database
 * says about this person: their memberships, each dealership's standing with Carza, and nothing they
 * typed or picked. There is no role to choose.
 *
 * - dashboard: they belong to exactly one approved dealership.
 * - choose: they belong to several approved dealerships (a dealer group) and pick which one to open.
 * - finish: a new account with an application saved from Create Dealer Account, not yet submitted.
 * - application: an application of theirs is waiting, needs more information, was declined, or their
 *   dealership is suspended. No Dealer Tools.
 * - unavailable: they are staff at a dealership that isn't approved right now. No Dealer Tools.
 * - join: no dealership at all.
 */
export type DealerDestination =
  | { kind: 'dashboard'; dealershipId: string }
  | { kind: 'choose'; dealerships: DealerMembership[] }
  | { kind: 'finish' }
  | { kind: 'application' }
  | { kind: 'unavailable' }
  | { kind: 'join' };

export function dealerDestination(
  memberships: readonly DealerMembership[],
  hasDraft: boolean,
): DealerDestination {
  const approved = memberships.filter((m) => m.status === 'verified');
  if (approved.length === 1 && approved[0])
    return { kind: 'dashboard', dealershipId: approved[0].dealershipId };
  if (approved.length > 1) return { kind: 'choose', dealerships: approved };
  if (memberships.some((m) => m.role === 'owner')) return { kind: 'application' };
  if (hasDraft) return { kind: 'finish' };
  return memberships.length ? { kind: 'unavailable' } : { kind: 'join' };
}

/** Whether this person already has an application open (waiting, or sent back): one at a time. */
export const hasOpenApplication = (memberships: readonly DealerMembership[]) =>
  memberships.some(
    (m) => m.role === 'owner' && (m.status === 'pending' || m.status === 'needs_info'),
  );

/** What Carza can decide for a dealership in this state. Mirrors review_dealer_application(). */
export function dealerReviewActions(
  status: VerificationStatus,
  website: { address: string | null; reviewed: boolean },
): DealerReviewAction[] {
  switch (status) {
    case 'pending':
      return ['approve', 'request_info', 'decline'];
    case 'needs_info':
      return ['approve', 'decline'];
    case 'verified':
      return website.address && !website.reviewed ? ['review_website', 'suspend'] : ['suspend'];
    case 'suspended':
      return ['reinstate'];
    case 'rejected':
      return ['reopen'];
  }
}

/** A dealership's id, as a request names it. */
export const dealershipIdSchema = z.guid();

/**
 * The dealer login's mark. A browser working in Dealer Tools keeps `<dealership id>.<login id>` in a
 * cookie, so that Marketplace, Community and News show the dealer login's tabs there. It belongs to the
 * login it was set in, and it is not a permission: whoever reads it still checks the membership.
 */
export const dealerDoorMark = (dealershipId: string, loginId: string) =>
  `${dealershipId}.${loginId}`;

/**
 * The dealership a mark names, or null: when there is no mark, it is not two parts, it does not name a
 * dealership id, or it was set in another login than `loginId` (so signing out, or in again through
 * any door, leaves an old mark meaning nothing).
 */
export function markedDealership(mark: string | undefined, loginId: string | null) {
  if (!mark || !loginId) return null;
  const [dealershipId, login, ...more] = mark.split('.');
  if (more.length > 0 || login !== loginId) return null;
  return dealershipIdSchema.safeParse(dealershipId).data ?? null;
}
