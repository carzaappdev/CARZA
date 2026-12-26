import type { ListingStatus, SaleSource } from '../constants/enums';
import type { ListingStateAction } from '../schemas/dealer-listing';

/** The inventory screen's tabs, in the approved order (Drafts shows only when there are some). */
export const INVENTORY_TABS = ['active', 'paused', 'draft', 'sold', 'all'] as const;
export type InventoryTab = (typeof INVENTORY_TABS)[number];

export const INVENTORY_TAB_LABELS: Record<InventoryTab, string> = {
  active: 'Active',
  paused: 'Paused',
  draft: 'Drafts',
  sold: 'Past / Sold',
  all: 'All',
};

/** What the status pill on a car says. */
export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  draft: 'Draft',
  active: 'Active',
  pending: 'Sale pending',
  paused: 'Paused',
  sold: 'Sold',
  removed: 'Removed',
};

export const SALE_SOURCE_LABELS: Record<SaleSource, string> = {
  carza: 'Sold on CARZA',
  elsewhere: 'Sold elsewhere',
};

/**
 * Which tab a listing belongs to. A car with a sale pending is still on the Marketplace, so it counts
 * as active. A removed listing is on none: the inventory leaves deleted cars out.
 */
export function inventoryTab(status: ListingStatus): Exclude<InventoryTab, 'all'> | null {
  switch (status) {
    case 'active':
    case 'pending':
      return 'active';
    case 'paused':
      return 'paused';
    case 'draft':
      return 'draft';
    case 'sold':
      return 'sold';
    case 'removed':
      return null;
  }
}

export function inventoryCounts(listings: readonly { status: ListingStatus }[]) {
  const counts: Record<InventoryTab, number> = {
    active: 0,
    paused: 0,
    draft: 0,
    sold: 0,
    all: listings.length,
  };
  for (const listing of listings) {
    const tab = inventoryTab(listing.status);
    if (tab) counts[tab] += 1;
  }
  return counts;
}

export const inInventoryTab = (status: ListingStatus, tab: InventoryTab) =>
  tab === 'all' || inventoryTab(status) === tab;

/** "Search inventory by car or stock number": every word typed must appear somewhere in the car. */
export function matchesInventorySearch(
  car: {
    year: number;
    make: string;
    model: string;
    trim: string | null;
    stockNumber: string | null;
  },
  query: string,
) {
  const haystack =
    `${car.year} ${car.make} ${car.model} ${car.trim ?? ''} ${car.stockNumber ?? ''}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** What can put a car's state right: a move of its own, or taking its sale off the record. */
export type ListingAction = ListingStateAction | 'undoSale';

/**
 * What a dealer can do with a listing in this state. Mirrors the database's rules (the listing status
 * machine, record_listing_sale and undo_listing_sale), so the screen never offers a button that will
 * be refused. `admin` is for the dealership's owner and admins only, on the car's own page.
 */
export function listingActions(status: ListingStatus): {
  edit: boolean;
  recordSale: boolean;
  state: ListingStateAction[];
  admin: ListingAction[];
} {
  switch (status) {
    case 'draft':
      return { edit: true, recordSale: false, state: ['publish', 'delete'], admin: [] };
    case 'active':
    case 'pending':
      return { edit: true, recordSale: true, state: ['pause'], admin: ['remove'] };
    case 'paused':
      return { edit: true, recordSale: true, state: ['resume'], admin: ['remove'] };
    case 'sold':
      // Nothing about a sold car changes but the sale itself, if it was a mistake.
      return { edit: false, recordSale: false, state: [], admin: ['undoSale'] };
    case 'removed':
      return { edit: false, recordSale: false, state: [], admin: [] };
  }
}
