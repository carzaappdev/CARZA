import { describe, expect, it } from 'vitest';
import { LISTING_STATUSES, type ListingStatus } from '../constants/enums';
import {
  countsAsListed,
  privateListingActions,
  privateListingsFull,
} from '../logic/private-listings';
import { privateListingSchema, privateListingStateSchema } from './private-listing';

const base = {
  year: '2019',
  makeId: '4',
  modelId: '77',
  trim: ' Competition ',
  vin: '',
  mileage: '41,200',
  price: '$34,500',
  postalCode: ' 84101 ',
  phone: '',
};
const fails = (patch: Record<string, unknown>) =>
  !privateListingSchema.safeParse({ ...base, ...patch }).success;

describe('privateListingSchema', () => {
  it('reads what a member types', () => {
    expect(privateListingSchema.parse(base)).toMatchObject({
      year: 2019,
      makeId: 4,
      modelId: 77,
      trim: 'Competition',
      mileage: 41200,
      price: 34500,
      postalCode: '84101',
    });
  });

  it('has no stock number and no condition: those are a dealer’s', () => {
    const parsed = privateListingSchema.parse({ ...base, stockNumber: 'A1', condition: 'new' });
    expect(parsed).not.toHaveProperty('stockNumber');
    expect(parsed).not.toHaveProperty('condition');
  });

  it('needs a 5-digit ZIP code', () => {
    expect(fails({ postalCode: '' })).toBe(true);
    expect(fails({ postalCode: '8410' })).toBe(true);
    expect(fails({ postalCode: 'SLC' })).toBe(true);
  });

  it('takes a phone number or none', () => {
    expect(privateListingSchema.parse(base).phone).toBeUndefined();
    expect(privateListingSchema.parse({ ...base, phone: ' (801) 555-0100 ' }).phone).toBe(
      '(801) 555-0100',
    );
    expect(fails({ phone: 'call me' })).toBe(true);
    expect(fails({ phone: '555' })).toBe(true);
    expect(fails({ phone: '(...) ...-....' })).toBe(true);
  });
});

describe('what a member can do with their own listing', () => {
  it('follows the listing’s state', () => {
    expect(privateListingActions('draft')).toEqual({ edit: true, state: ['publish', 'remove'] });
    expect(privateListingActions('active')).toEqual({
      edit: true,
      state: ['pause', 'sold', 'remove'],
    });
    expect(privateListingActions('paused')).toEqual({
      edit: true,
      state: ['resume', 'sold', 'remove'],
    });
  });

  it('leaves a sold or removed listing alone', () => {
    for (const status of ['sold', 'removed'] as const) {
      expect(privateListingActions(status)).toEqual({ edit: false, state: [] });
      expect(countsAsListed(status)).toBe(false);
    }
    expect(LISTING_STATUSES.filter(countsAsListed)).toEqual([
      'draft',
      'active',
      'pending',
      'paused',
    ]);
  });

  it('is full at five listed cars, not counting sold or removed ones', () => {
    const cars = (...statuses: ListingStatus[]) => statuses.map((status) => ({ status }));
    expect(privateListingsFull(cars('draft', 'active', 'pending', 'paused'))).toBe(false);
    expect(
      privateListingsFull(cars('draft', 'active', 'pending', 'paused', 'sold', 'removed')),
    ).toBe(false);
    expect(privateListingsFull(cars('draft', 'active', 'pending', 'paused', 'paused'))).toBe(true);
  });

  it('only accepts a known action for a real listing id', () => {
    const listingId = '11111111-2222-3333-4444-555555555555';
    expect(privateListingStateSchema.safeParse({ listingId, action: 'sold' }).success).toBe(true);
    expect(privateListingStateSchema.safeParse({ listingId, action: 'delete' }).success).toBe(
      false,
    );
    expect(privateListingStateSchema.safeParse({ listingId: 'x', action: 'sold' }).success).toBe(
      false,
    );
  });
});
