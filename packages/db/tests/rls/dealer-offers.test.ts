import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admin,
  anon,
  cleanup,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// Offers on cars are switched off (Mahdy, 2026-12-12: dealers would face too many spam offers). The
// tables and the functions are still in the database, but the three functions that make or answer an
// offer are closed to every caller, so nobody can do either by calling the API directly.

let owner: TestUser;
let buyer: TestUser;
let listingId: string;

beforeAll(async () => {
  [owner, buyer] = await Promise.all([createUser('closedowner'), createUser('closedbuyer')]);
  const dealer = await createDealership(owner);
  ({ listingId } = await createListing(owner, { dealershipId: dealer }));
});
afterAll(cleanup);

/** Everyone who could try: a member, the dealership's owner, a visitor, and the server's own key. */
const callers = () =>
  [
    ['a member', buyer.client],
    ['the dealership’s owner', owner.client],
    ['a visitor', anon()],
    ['the server', admin],
  ] as const;

describe('offers on cars are closed', () => {
  it('nobody can make one', async () => {
    for (const [who, client] of callers()) {
      const made = await client.rpc('make_offer', {
        p_listing_id: listingId,
        p_amount_cents: 1_400_000,
      });
      expect(made.error?.code, who).toBe('42501');
      expect(made.data, who).toBeNull();
    }
    const { data } = await admin.from('offers').select('id').eq('listing_id', listingId);
    expect(data).toEqual([]);
  });

  it('nobody can answer one, as the dealer or as the buyer', async () => {
    for (const [who, client] of callers()) {
      for (const fn of ['respond_to_offer', 'answer_offer'] as const) {
        const answered = await client.rpc(fn, { p_offer_id: randomUUID(), p_action: 'accept' });
        expect(answered.error?.code, `${who}: ${fn}`).toBe('42501');
      }
    }
  });
});
