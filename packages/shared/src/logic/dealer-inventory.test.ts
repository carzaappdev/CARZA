import { describe, expect, it } from 'vitest';
import { LISTING_STATUSES } from '../constants/enums';
import {
  inInventoryTab,
  inventoryCounts,
  inventoryTab,
  listingActions,
  matchesInventorySearch,
} from './dealer-inventory';

describe('inventory tabs', () => {
  it('puts every status on the right tab', () => {
    expect(Object.fromEntries(LISTING_STATUSES.map((s) => [s, inventoryTab(s)]))).toEqual({
      draft: 'draft',
      active: 'active',
      pending: 'active',
      sold: 'sold',
      removed: null,
      paused: 'paused',
    });
  });

  it('counts each tab, with everything under All', () => {
    const cars = (
      ['active', 'active', 'pending', 'paused', 'sold', 'draft', 'removed'] as const
    ).map((status) => ({ status }));
    expect(inventoryCounts(cars)).toEqual({ active: 3, paused: 1, draft: 1, sold: 1, all: 7 });
  });

  it('never shows a paused or sold car on the Active tab', () => {
    expect(inInventoryTab('paused', 'active')).toBe(false);
    expect(inInventoryTab('sold', 'active')).toBe(false);
    expect(inInventoryTab('sold', 'sold')).toBe(true);
    expect(inInventoryTab('removed', 'all')).toBe(true);
  });
});

describe('matchesInventorySearch', () => {
  const car = {
    year: 2024,
    make: 'Land Rover',
    model: 'Range Rover',
    trim: 'SV P530',
    stockNumber: 'R2087',
  };

  it('finds a car by any of its words, in any order and case', () => {
    for (const query of [
      '',
      '  ',
      'range',
      'RANGE rover',
      'sv 2024',
      'r2087',
      'rover land',
      'p530',
    ])
      expect(matchesInventorySearch(car, query), query).toBe(true);
  });

  it('needs every word to match', () => {
    for (const query of ['porsche', 'range 2023', 'r2088'])
      expect(matchesInventorySearch(car, query), query).toBe(false);
  });

  it('copes with a car that has no trim or stock number', () => {
    expect(matchesInventorySearch({ ...car, trim: null, stockNumber: null }, 'range')).toBe(true);
    expect(matchesInventorySearch({ ...car, trim: null, stockNumber: null }, 'null')).toBe(false);
  });
});

describe('listingActions', () => {
  it('offers pause for cars on sale, resume for paused ones, publish for drafts', () => {
    expect(listingActions('active').state).toEqual(['pause']);
    expect(listingActions('pending').state).toEqual(['pause']);
    expect(listingActions('paused').state).toEqual(['resume']);
    expect(listingActions('draft').state).toEqual(['publish', 'delete']);
  });

  it('lets a sale be recorded for a listed car only', () => {
    expect(LISTING_STATUSES.filter((s) => listingActions(s).recordSale)).toEqual([
      'active',
      'pending',
      'paused',
    ]);
  });

  it('offers nothing for sold or removed cars: they are history', () => {
    for (const status of ['sold', 'removed'] as const)
      expect(listingActions(status)).toMatchObject({ edit: false, recordSale: false, state: [] });
  });

  it('keeps deleting a car that was on sale, and undoing a sale, for the owner and admins', () => {
    expect(Object.fromEntries(LISTING_STATUSES.map((s) => [s, listingActions(s).admin]))).toEqual({
      draft: [],
      active: ['remove'],
      pending: ['remove'],
      paused: ['remove'],
      sold: ['undoSale'],
      removed: [],
    });
  });
});
