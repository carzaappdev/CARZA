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
// tables and the functions are still in the database, but nobody can make, answer or read an offer
// by calling the API directly, and the server's own key can only look.

let owner: TestUser;
let buyer: TestUser;
let dealer: string;
let listingId: string;

beforeAll(async () => {
  [owner, buyer] = await Promise.all([createUser('closedowner'), createUser('closedbuyer')]);
  dealer = await createDealership(owner);
  ({ listingId } = await createListing(owner, { dealershipId: dealer }));
});
afterAll(cleanup);

const members = () =>
  [
    ['a member', buyer.client],
    ['the dealership’s owner', owner.client],
    ['a visitor', anon()],
  ] as const;
/** Everyone who could try: the three above and the server's own key. */
const callers = () => [...members(), ['the server', admin]] as const;

describe('offers on cars are closed', () => {
  it('nobody can make one', async () => {
    for (const [who, client] of callers()) {
      const made = await client.rpc('make_offer', {
        p_listing_id: listingId,
        p_amount_cents: 1_400_000,
      });
      // The database's own refusal, before the function runs. (The function has a 42501 of its own
      // for a caller with no account, so the code alone would not prove it for a visitor or the server.)
      expect(made.error?.code, who).toBe('42501');
      expect(made.error?.message, who).toMatch(/permission denied for function make_offer/);
    }
    const { data } = await admin.from('offers').select('id').eq('listing_id', listingId);
    expect(data).toEqual([]);
  });

  it('nobody can answer one, as the dealer or as the buyer', async () => {
    for (const [who, client] of callers()) {
      for (const fn of ['respond_to_offer', 'answer_offer'] as const) {
        const answered = await client.rpc(fn, { p_offer_id: randomUUID(), p_action: 'accept' });
        expect(answered.error?.code, `${who}: ${fn}`).toBe('42501');
        expect(answered.error?.message, `${who}: ${fn}`).toMatch(
          new RegExp(`permission denied for function ${fn}`),
        );
      }
    }
  });

  it('nobody reads offers or their history', async () => {
    for (const [who, client] of members()) {
      for (const table of ['offers', 'offer_events'] as const) {
        const read = await client.from(table).select('id');
        expect(read.error?.code, `${who}: ${table}`).toBe('42501');
        expect(read.data, `${who}: ${table}`).toBeNull();
      }
    }
  });

  it('the server’s own key can look and nothing more', async () => {
    for (const table of ['offers', 'offer_events'] as const)
      expect((await admin.from(table).select('id')).error, table).toBeNull();

    const offer = {
      listing_id: listingId,
      dealership_id: dealer,
      buyer_id: buyer.id,
      vehicle_title: 'A car',
      amount_cents: 1_400_000,
    };
    const refused = await Promise.all([
      admin.from('offers').insert(offer),
      admin.from('offers').update({ status: 'closed' }).eq('listing_id', listingId),
      admin.from('offers').delete().eq('listing_id', listingId),
      admin
        .from('offer_events')
        .insert({ offer_id: randomUUID(), actor_side: 'system', action: 'closed' }),
      admin.from('offer_events').delete().eq('offer_id', randomUUID()),
    ]);
    expect(refused.map((r) => r.error?.code)).toEqual(Array(refused.length).fill('42501'));
  });
});
