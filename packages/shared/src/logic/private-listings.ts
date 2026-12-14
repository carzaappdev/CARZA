import type { ListingStatus } from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { PRIVATE_LISTING_ACTIONS, type PrivateListingAction } from '../schemas/private-listing';

/**
 * Each thing a member can do to their own listing: the states it applies to and the state it leaves
 * the car in. Mirrors the database's status machine, so the screen never offers a button that will
 * be refused, and the server only ever asks for a move the database allows.
 */
export const PRIVATE_LISTING_MOVES: Record<
  PrivateListingAction,
  { from: readonly ListingStatus[]; to: ListingStatus }
> = {
  publish: { from: ['draft'], to: 'active' },
  pause: { from: ['active', 'pending'], to: 'paused' },
  resume: { from: ['paused'], to: 'active' },
  sold: { from: ['active', 'pending', 'paused'], to: 'sold' },
  remove: { from: ['draft', 'active', 'pending', 'paused'], to: 'removed' },
};

/** What a member can do with their own listing in this state. Sold and removed are history. */
export function privateListingActions(status: ListingStatus): {
  edit: boolean;
  state: PrivateListingAction[];
} {
  const state = PRIVATE_LISTING_ACTIONS.filter((a) =>
    PRIVATE_LISTING_MOVES[a].from.includes(status),
  );
  return { edit: state.length > 0, state };
}

/** Whether this listing takes up one of the member's places (LIMITS.privateListingsMax). */
export const countsAsListed = (status: ListingStatus) => status !== 'sold' && status !== 'removed';

/** Whether the member has as many cars listed as they may, so can't add another yet. */
export const privateListingsFull = (listings: readonly { status: ListingStatus }[]) =>
  listings.filter((l) => countsAsListed(l.status)).length >= LIMITS.privateListingsMax;
