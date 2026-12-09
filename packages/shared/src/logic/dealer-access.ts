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
