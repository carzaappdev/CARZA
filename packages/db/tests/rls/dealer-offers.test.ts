import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// Offers: a buyer's offer on Dealer A's car is closed to Dealer B and to other buyers; nobody can make
// two offers on one car, accept two offers on one car, or answer an offer twice; a sale closes what
// is still in play; and every step is on the record.

let ownerA: TestUser;
let staffA: TestUser;
let staffB: TestUser;
let buyer: TestUser;
let buyer2: TestUser;
let dealerA: string;
let dealerB: string;

beforeAll(async () => {
  [ownerA, staffA, staffB] = await Promise.all([
    createUser('offerowner'),
    createUser('offerstaffa'),
    createUser('offerstaffb'),
  ]);
  dealerA = await createDealership(ownerA);
  dealerB = await createDealership(staffB);
  await addMember(dealerA, staffA, 'staff');
});
afterAll(cleanup);

/** A buyer can make ten offers an hour, so each group of tests gets buyers of its own. */
const freshBuyers = async () => {
  [buyer, buyer2] = await Promise.all([createUser('offerbuyer'), createUser('offerbuyer2')]);
};

const car = async () => (await createListing(ownerA, { dealershipId: dealerA })).listingId;

const offer = async (as: TestUser, listingId: string, cents = 1_400_000, message?: string) => {
  const { data, error } = await as.client.rpc('make_offer', {
    p_listing_id: listingId,
    p_amount_cents: cents,
    p_message: message,
  });
  if (error || !data) throw error ?? new Error('make_offer failed');
  return data;
};

const row = async (id: string) =>
  (
    await admin
      .from('offers')
      .select('status, amount_cents, counter_cents, buyer_id')
      .eq('id', id)
      .single()
  ).data;

const history = async (id: string) =>
  (
    (
      await admin
        .from('offer_events')
        .select('action, actor_side, amount_cents')
        .eq('offer_id', id)
        .order('id')
    ).data ?? []
  ).map((e) => `${e.actor_side}:${e.action}:${e.amount_cents}`);

const told = async (user: TestUser, offerId: string) =>
  (
    (
      await admin
        .from('notifications')
        .select('type, data')
        .eq('user_id', user.id)
        .eq('data->>offer_id', offerId)
        .order('created_at')
    ).data ?? []
  ).map((n) => n.type);

const respond = (as: TestUser, id: string, action: string, counter?: number) =>
  as.client.rpc('respond_to_offer', {
    p_offer_id: id,
    p_action: action,
    p_counter_cents: counter,
  });

const answer = (as: TestUser, id: string, action: string, cents?: number) =>
  as.client.rpc('answer_offer', { p_offer_id: id, p_action: action, p_amount_cents: cents });

describe('who can see an offer', () => {
  let listing: string;
  let id: string;

  beforeAll(async () => {
    await freshBuyers();
    listing = await car();
    id = await offer(buyer, listing, 1_400_000, '  Cash buyer, can collect this week.  ');
  });

  it('is kept with the car’s name, the amount and the buyer’s note', async () => {
    const { data } = await buyer.client
      .from('offers')
      .select('vehicle_title, amount_cents, message, status, dealership_id')
      .eq('id', id)
      .single();
    expect(data).toMatchObject({
      amount_cents: 1_400_000,
      message: 'Cash buyer, can collect this week.',
      status: 'open',
      dealership_id: dealerA,
    });
    expect(data?.vehicle_title).toMatch(/^2020 /);
  });

  it('the buyer and the dealership’s staff see it; another dealership and another buyer do not', async () => {
    const seen = async (as: TestUser) =>
      (await as.client.from('offers').select('id').eq('id', id)).data?.length;
    expect(await seen(buyer)).toBe(1);
    expect(await seen(staffA)).toBe(1);
    expect(await seen(ownerA)).toBe(1);
    expect(await seen(staffB)).toBe(0);
    expect(await seen(buyer2)).toBe(0);
    expect((await anon().from('offers').select('id').eq('id', id)).data ?? []).toHaveLength(0);
  });

  it('its history follows the same rule', async () => {
    const seen = async (as: TestUser) =>
      (await as.client.from('offer_events').select('id').eq('offer_id', id)).data?.length;
    expect(await seen(buyer)).toBe(1);
    expect(await seen(staffA)).toBe(1);
    expect(await seen(staffB)).toBe(0);
    expect(await seen(buyer2)).toBe(0);
  });

  it('tells the dealership’s staff, and nobody at another dealership', async () => {
    expect(await told(staffA, id)).toEqual(['offer_received']);
    expect(await told(ownerA, id)).toEqual(['offer_received']);
    expect(await told(staffB, id)).toEqual([]);
  });

  it('cannot be written to directly by anyone', async () => {
    for (const user of [buyer, staffA, ownerA]) {
      const insert = await user.client.from('offers').insert({
        listing_id: listing,
        dealership_id: dealerA,
        buyer_id: user.id,
        vehicle_title: 'Free car',
        amount_cents: 100,
      });
      expect(insert.error).not.toBeNull();
      await user.client.from('offers').update({ status: 'accepted' }).eq('id', id);
      await user.client.from('offers').delete().eq('id', id);
      await user.client
        .from('offer_events')
        .insert({ offer_id: id, actor_side: 'dealer', action: 'accepted', amount_cents: 100 });
    }
    expect(await row(id)).toMatchObject({ status: 'open', amount_cents: 1_400_000 });
    expect(await history(id)).toEqual(['buyer:offered:1400000']);
  });

  it('its history can never be edited, even by the server', async () => {
    const edit = await admin.from('offer_events').update({ amount_cents: 100 }).eq('offer_id', id);
    expect(edit.error).not.toBeNull();
    expect(await history(id)).toEqual(['buyer:offered:1400000']);
  });

  it('another dealership cannot answer it, and a buyer cannot answer for the dealer', async () => {
    for (const user of [staffB, buyer, buyer2]) {
      const { error } = await respond(user, id, 'accept');
      expect(error?.code).toBe('P0002');
    }
    // Nor can anyone but the buyer who made it answer as the buyer.
    for (const user of [staffA, staffB, buyer2]) {
      const { error } = await answer(user, id, 'withdraw');
      expect(error?.code).toBe('P0002');
    }
    expect((await row(id))?.status).toBe('open');
  });

  it('is on the dealership’s record, which another dealership cannot read', async () => {
    const log = (as: TestUser) =>
      as.client.from('dealership_audit_log').select('action, actor_kind').eq('entity_id', id);
    expect((await log(staffA)).data).toEqual([{ action: 'offer.received', actor_kind: 'buyer' }]);
    expect((await log(staffB)).data).toEqual([]);
    expect((await log(buyer)).data).toEqual([]);
  });
});

describe('making an offer', () => {
  beforeAll(freshBuyers);

  it('is one live offer per buyer per car', async () => {
    const listing = await car();
    await offer(buyer, listing);
    const again = await buyer.client.rpc('make_offer', {
      p_listing_id: listing,
      p_amount_cents: 1_450_000,
    });
    expect(again.error?.message).toMatch(/already have an offer/);
    // A different buyer can still offer on the same car.
    await expect(offer(buyer2, listing)).resolves.toBeTruthy();
  });

  it('two taps at the same moment make one offer', async () => {
    const listing = await car();
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        buyer.client.rpc('make_offer', { p_listing_id: listing, p_amount_cents: 1_300_000 }),
      ),
    );
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    const { data } = await admin.from('offers').select('id').eq('listing_id', listing);
    expect(data).toHaveLength(1);
  });

  it('needs a real amount', async () => {
    const listing = await car();
    for (const cents of [0, 50, -100, 2_000_000_000_00]) {
      const { error } = await buyer.client.rpc('make_offer', {
        p_listing_id: listing,
        p_amount_cents: cents,
      });
      expect(error?.code).toBe('22023');
    }
  });

  it('is only for cars on sale from an approved dealership', async () => {
    const draft = (await createListing(ownerA, { dealershipId: dealerA, status: 'draft' }))
      .listingId;
    const paused = await car();
    await ownerA.client.from('listings').update({ status: 'paused' }).eq('id', paused);
    const privateSale = (await createListing(buyer2)).listingId;
    // A dealership that has lost its approval: its cars are off the market.
    const suspendedOwner = await createUser('offersuspended');
    const suspendedDealer = await createDealership(suspendedOwner);
    const suspended = (await createListing(suspendedOwner, { dealershipId: suspendedDealer }))
      .listingId;
    await admin
      .from('dealerships')
      .update({ verification_status: 'suspended' })
      .eq('id', suspendedDealer);

    for (const listing of [draft, paused, privateSale, suspended]) {
      const { error } = await buyer.client.rpc('make_offer', {
        p_listing_id: listing,
        p_amount_cents: 1_000_000,
      });
      expect(error?.code).toBe('P0002');
    }
  });

  it('is not for the dealership’s own people, or for someone signed out', async () => {
    const listing = await car();
    for (const user of [ownerA, staffA]) {
      const { error } = await user.client.rpc('make_offer', {
        p_listing_id: listing,
        p_amount_cents: 1_000_000,
      });
      expect(error?.message).toMatch(/own dealership/);
    }
    const signedOut = await anon().rpc('make_offer', {
      p_listing_id: listing,
      p_amount_cents: 1_000_000,
    });
    expect(signedOut.error).not.toBeNull();
    // Staff of another dealership are ordinary buyers here.
    await expect(offer(staffB, listing)).resolves.toBeTruthy();
  });

  it('is limited to ten an hour', async () => {
    const keen = await createUser('offerkeen');
    const cars = await Promise.all(Array.from({ length: 11 }, car));
    for (const listing of cars.slice(0, 10)) await offer(keen, listing);
    const { error } = await keen.client.rpc('make_offer', {
      p_listing_id: cars[10] ?? '',
      p_amount_cents: 1_000_000,
    });
    expect(error?.message).toMatch(/rate limit/i);
  });
});

describe('the dealership answers', () => {
  beforeAll(freshBuyers);

  it('accepting agrees a price; it does not sell the car', async () => {
    const listing = await car();
    const id = await offer(buyer, listing, 1_420_000);
    expect((await respond(staffA, id, 'accept')).error).toBeNull();

    expect(await row(id)).toMatchObject({ status: 'accepted', amount_cents: 1_420_000 });
    expect(await told(buyer, id)).toEqual(['offer_accepted']);
    const { data } = await admin.from('listings').select('status').eq('id', listing).single();
    expect(data?.status).toBe('active');
    expect(
      (await admin.from('listing_sales').select('listing_id').eq('listing_id', listing)).data,
    ).toEqual([]);
  });

  it('an offer can be answered once', async () => {
    const id = await offer(buyer, await car());
    expect((await respond(staffA, id, 'accept')).error).toBeNull();
    expect((await respond(ownerA, id, 'accept')).error?.message).toMatch(/already been answered/);
    expect((await respond(ownerA, id, 'counter', 1_480_000)).error?.message).toMatch(
      /already been answered/,
    );
  });

  it('two people answering at the same moment give one answer', async () => {
    const id = await offer(buyer, await car());
    const results = await Promise.all([
      respond(staffA, id, 'accept'),
      respond(ownerA, id, 'counter', 1_480_000),
      respond(ownerA, id, 'accept'),
    ]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(await history(id)).toHaveLength(2);
  });

  it('only one offer on a car can be accepted at a time', async () => {
    const listing = await car();
    const first = await offer(buyer, listing, 1_400_000);
    const second = await offer(buyer2, listing, 1_450_000);
    expect((await respond(staffA, first, 'accept')).error).toBeNull();
    expect((await respond(staffA, second, 'accept')).error?.message).toMatch(/already accepted/);
    expect((await row(second))?.status).toBe('open');

    // The deal fell through: declining the accepted offer frees the car for the other one.
    expect((await respond(staffA, first, 'decline')).error).toBeNull();
    expect((await respond(staffA, second, 'accept')).error).toBeNull();
    expect(await told(buyer, first)).toEqual(['offer_accepted', 'offer_declined']);
  });

  it('two offers on one car accepted at the same moment: one wins', async () => {
    const listing = await car();
    const [first, second] = await Promise.all([offer(buyer, listing), offer(buyer2, listing)]);
    const results = await Promise.all([
      respond(staffA, first, 'accept'),
      respond(ownerA, second, 'accept'),
    ]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    const { data } = await admin
      .from('offers')
      .select('status')
      .eq('listing_id', listing)
      .eq('status', 'accepted');
    expect(data).toHaveLength(1);
  });

  it('a counter needs a price that is not the buyer’s own', async () => {
    const id = await offer(buyer, await car(), 1_400_000);
    expect((await respond(staffA, id, 'counter')).error?.code).toBe('22023');
    expect((await respond(staffA, id, 'counter', 1_400_000)).error?.code).toBe('22023');
    expect((await respond(staffA, id, 'sell')).error?.code).toBe('22023');
    expect((await row(id))?.status).toBe('open');
  });

  it('every step is on the dealership’s record with who did it', async () => {
    const id = await offer(buyer, await car(), 1_400_000);
    await respond(staffA, id, 'counter', 1_470_000);
    await answer(buyer, id, 'revise', 1_450_000);
    await respond(ownerA, id, 'decline');
    const { data } = await ownerA.client
      .from('dealership_audit_log')
      .select('action, actor_id, actor_kind, summary')
      .eq('entity_id', id)
      .order('id');
    expect(data).toEqual([
      expect.objectContaining({
        action: 'offer.received',
        actor_id: buyer.id,
        actor_kind: 'buyer',
      }),
      {
        action: 'offer.countered',
        actor_id: staffA.id,
        actor_kind: 'member',
        summary: 'Counteroffer sent',
      },
      expect.objectContaining({ action: 'offer.revised', actor_id: buyer.id, actor_kind: 'buyer' }),
      {
        action: 'offer.declined',
        actor_id: ownerA.id,
        actor_kind: 'member',
        summary: 'Offer declined',
      },
    ]);
  });
});

describe('the buyer answers', () => {
  beforeAll(freshBuyers);

  it('a counter the buyer accepts becomes the agreed price', async () => {
    const id = await offer(buyer, await car(), 1_400_000);
    expect((await respond(staffA, id, 'counter', 1_470_000)).error).toBeNull();
    expect(await row(id)).toMatchObject({ status: 'countered', counter_cents: 1_470_000 });
    expect(await told(buyer, id)).toEqual(['offer_countered']);

    // The dealer has had their say until the buyer answers.
    expect((await respond(staffA, id, 'accept')).error?.message).toMatch(/already been answered/);

    expect((await answer(buyer, id, 'accept')).error).toBeNull();
    expect(await row(id)).toMatchObject({
      status: 'accepted',
      amount_cents: 1_470_000,
      counter_cents: null,
    });
    expect(await told(staffA, id)).toEqual(['offer_received', 'offer_accepted']);
    expect(await history(id)).toEqual([
      'buyer:offered:1400000',
      'dealer:countered:1470000',
      'buyer:accepted:1470000',
    ]);
  });

  it('the buyer can come back with a new amount, which reopens the offer', async () => {
    const id = await offer(buyer, await car(), 1_400_000);
    expect((await answer(buyer, id, 'accept')).error?.message).toMatch(/no counteroffer/);
    expect((await answer(buyer, id, 'revise', 1_400_000)).error?.code).toBe('22023');
    await respond(staffA, id, 'counter', 1_470_000);

    expect((await answer(buyer, id, 'revise', 1_440_000)).error).toBeNull();
    expect(await row(id)).toMatchObject({
      status: 'open',
      amount_cents: 1_440_000,
      counter_cents: null,
    });
    expect((await respond(staffA, id, 'accept')).error).toBeNull();
    expect((await answer(buyer, id, 'revise', 1_300_000)).error?.message).toMatch(
      /no longer be changed/,
    );
  });

  it('the buyer can withdraw, and then offer again', async () => {
    const listing = await car();
    const id = await offer(buyer, listing);
    expect((await answer(buyer, id, 'withdraw')).error).toBeNull();
    expect((await row(id))?.status).toBe('withdrawn');
    expect(await told(staffA, id)).toEqual(['offer_received', 'offer_withdrawn']);
    expect((await answer(buyer, id, 'withdraw')).error?.message).toMatch(/already closed/);
    expect((await respond(staffA, id, 'accept')).error?.message).toMatch(/already been answered/);
    await expect(offer(buyer, listing)).resolves.toBeTruthy();
  });

  it('accepting and withdrawing at the same moment: one of them happens', async () => {
    const id = await offer(buyer, await car());
    const [accepted, withdrawn] = await Promise.all([
      respond(staffA, id, 'accept'),
      answer(buyer, id, 'withdraw'),
    ]);
    // Withdrawing an accepted offer is allowed, so both may succeed in that order; never the reverse.
    const status = (await row(id))?.status;
    if (accepted.error) expect(status).toBe('withdrawn');
    else expect(['accepted', 'withdrawn']).toContain(status);
    expect(withdrawn.error && accepted.error).toBeFalsy();
  });
});

describe('when the car is sold or taken down', () => {
  beforeAll(freshBuyers);

  const sell = (listing: string, source: 'carza' | 'elsewhere') =>
    staffA.client.rpc('record_listing_sale', {
      p_listing_id: listing,
      p_source: source,
      p_amount_cents: 1_450_000,
    });

  it('sold elsewhere: every offer still in play is closed and its buyer told', async () => {
    const listing = await car();
    const accepted = await offer(buyer, listing, 1_450_000);
    const open = await offer(buyer2, listing, 1_300_000);
    const declined = await offer(staffB, listing, 900_000);
    await respond(staffA, accepted, 'accept');
    await respond(staffA, declined, 'decline');

    expect((await sell(listing, 'elsewhere')).error).toBeNull();
    expect((await row(accepted))?.status).toBe('closed');
    expect((await row(open))?.status).toBe('closed');
    expect((await row(declined))?.status).toBe('declined');
    expect((await history(open)).at(-1)).toBe('system:closed:1300000');

    const { data } = await admin
      .from('notifications')
      .select('type, data')
      .eq('user_id', buyer2.id)
      .eq('data->>offer_id', open);
    expect(data).toEqual([
      { type: 'offer_declined', data: expect.objectContaining({ reason: 'sold' }) },
    ]);
  });

  it('sold on Carza: the accepted offer is completed by the sale, the others are closed', async () => {
    const listing = await car();
    const accepted = await offer(buyer, listing, 1_450_000);
    const countered = await offer(buyer2, listing, 1_300_000);
    await respond(staffA, countered, 'counter', 1_440_000);
    await respond(staffA, accepted, 'accept');

    expect((await sell(listing, 'carza')).error).toBeNull();
    expect((await row(accepted))?.status).toBe('completed');
    expect((await history(accepted)).at(-1)).toBe('system:completed:1450000');
    expect((await row(countered))?.status).toBe('closed');
    // Done is done: neither side can undo a completed offer.
    expect((await respond(staffA, accepted, 'decline')).error?.message).toMatch(/already closed/);
    expect((await answer(buyer, accepted, 'withdraw')).error?.message).toMatch(/already closed/);
    // The buyer whose offer completed is not told their offer was closed.
    expect(await told(buyer, accepted)).toEqual(['offer_accepted']);
  });

  // An answer used to lock the offer and only read the car, while a sale locks the car and then closes
  // its offers. When the two crossed, an offer accepted a moment before could end "closed: sold", as if
  // the car had gone to someone else, when the sale was that very deal.
  it('accepted at the moment the car is sold on Carza: the sale completes it, or the answer is refused', async () => {
    type Answer = PromiseLike<{ error: { code: string } | null }>;
    const race = async (accept: (id: string, who: TestUser) => Answer) => {
      const listing = await car();
      const who = await createUser('racebuyer');
      const id = await offer(who, listing, 1_450_000);
      return { listing, id, who, accept };
    };
    const races = await Promise.all([
      // The dealership accepts the buyer's offer...
      ...Array.from({ length: 6 }, () => race((id) => respond(ownerA, id, 'accept'))),
      // ...or the buyer accepts the dealership's counter.
      ...Array.from({ length: 6 }, async () => {
        const one = await race((id, who) => answer(who, id, 'accept'));
        expect((await respond(ownerA, one.id, 'counter', 1_460_000)).error).toBeNull();
        return one;
      }),
    ]);
    for (const { listing, id, who, accept } of races) {
      const [accepted, sold] = await Promise.all([accept(id, who), sell(listing, 'carza')]);
      expect(sold.error).toBeNull();
      // Refused means told so (the car is sold), not thrown out by a deadlock or anything else.
      if (accepted.error) expect(accepted.error.code).toBe('P0001');
      expect((await row(id))?.status).toBe(accepted.error ? 'closed' : 'completed');
    }
  });

  it('answers of every kind and a sale at once: nobody is left waiting, and nothing is left in play', async () => {
    const listing = await car();
    const crowd = await Promise.all(Array.from({ length: 4 }, () => createUser('crowdbuyer')));
    const ids = await Promise.all(
      crowd.map((who, i) => offer(who, listing, 1_300_000 + i * 10_000)),
    );
    expect((await respond(ownerA, ids[1]!, 'counter', 1_480_000)).error).toBeNull();

    const results = await Promise.all([
      respond(ownerA, ids[0]!, 'accept'),
      answer(crowd[1]!, ids[1]!, 'accept'),
      answer(crowd[2]!, ids[2]!, 'revise', 1_350_000),
      respond(staffA, ids[2]!, 'decline'),
      answer(crowd[3]!, ids[3]!, 'withdraw'),
      sell(listing, 'carza'),
    ]);
    // Each one waited its turn: none was thrown out as the loser of a deadlock, and the sale went in.
    for (const result of results) expect(result.error?.code).not.toBe('40P01');
    expect(results.at(-1)?.error).toBeNull();
    const { data: inPlay } = await admin
      .from('offers')
      .select('status')
      .eq('listing_id', listing)
      .in('status', ['open', 'countered', 'accepted']);
    expect(inPlay).toEqual([]);
    // An acceptance that got in before the sale was completed by it, not closed.
    for (const i of [0, 1]) {
      if (!results[i]!.error) expect((await row(ids[i]!))?.status).toBe('completed');
    }
  });

  it('sold on Carza with nothing accepted: every offer in play is closed', async () => {
    const listing = await car();
    const open = await offer(buyer, listing, 1_300_000);
    expect((await sell(listing, 'carza')).error).toBeNull();
    expect((await row(open))?.status).toBe('closed');
  });

  it('nothing more can happen to an offer on a sold car', async () => {
    const listing = await car();
    const id = await offer(buyer, listing);
    await respond(staffA, id, 'counter', 1_470_000);
    await sell(listing, 'elsewhere');

    expect((await answer(buyer, id, 'accept')).error).not.toBeNull();
    expect((await answer(buyer, id, 'revise', 1_460_000)).error).not.toBeNull();
    expect((await respond(staffA, id, 'accept')).error).not.toBeNull();
    const again = await buyer.client.rpc('make_offer', {
      p_listing_id: listing,
      p_amount_cents: 1_400_000,
    });
    expect(again.error?.code).toBe('P0002');
    expect((await row(id))?.status).toBe('closed');
  });

  it('a counter cannot be accepted while the car is paused, and the offer survives the pause', async () => {
    const listing = await car();
    const id = await offer(buyer, listing);
    await respond(staffA, id, 'counter', 1_470_000);
    await ownerA.client.from('listings').update({ status: 'paused' }).eq('id', listing);

    expect((await answer(buyer, id, 'accept')).error?.message).toMatch(/no longer available/);
    expect((await row(id))?.status).toBe('countered');
    // The buyer still sees which car their offer was on, though the listing is hidden from them.
    const { data } = await buyer.client
      .from('offers')
      .select('vehicle_title')
      .eq('id', id)
      .single();
    expect(data?.vehicle_title).toMatch(/^2020 /);
    expect((await buyer.client.from('listings').select('id').eq('id', listing)).data).toEqual([]);

    await ownerA.client.from('listings').update({ status: 'active' }).eq('id', listing);
    expect((await answer(buyer, id, 'accept')).error).toBeNull();
  });
});

describe('when someone leaves', () => {
  beforeAll(freshBuyers);

  it('a buyer who deletes their account withdraws their offers; the dealer keeps the history', async () => {
    const leaver = await createUser('offerleaver');
    const id = await offer(leaver, await car(), 1_350_000);
    const { error } = await admin.auth.admin.deleteUser(leaver.id);
    expect(error).toBeNull();

    expect(await row(id)).toMatchObject({ status: 'withdrawn', buyer_id: null });
    expect(await history(id)).toEqual(['buyer:offered:1350000', 'system:withdrawn:1350000']);
    expect((await staffA.client.from('offers').select('id').eq('id', id)).data).toHaveLength(1);
    expect((await respond(staffA, id, 'accept')).error?.message).toMatch(/already been answered/);
  });

  it('a suspended dealership can neither read nor answer its offers', async () => {
    const owner = await createUser('offersuspended');
    const dealer = await createDealership(owner);
    const { listingId } = await createListing(owner, { dealershipId: dealer });
    const id = await offer(buyer, listingId);
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', dealer);

    expect((await owner.client.from('offers').select('id').eq('id', id)).data).toEqual([]);
    expect((await respond(owner, id, 'accept')).error?.code).toBe('P0002');
    // The buyer can still take their offer back, and nobody at the dealership is pinged about it.
    expect((await answer(buyer, id, 'withdraw')).error).toBeNull();
    expect(await told(owner, id)).toEqual(['offer_received']);
  });

  it('staff of another dealership see none of this dealership’s offers, only ones they made themselves', async () => {
    const { data } = await staffB.client
      .from('offers')
      .select('buyer_id')
      .eq('dealership_id', dealerA);
    expect(data?.length).toBeGreaterThan(0);
    expect(data?.every((o) => o.buyer_id === staffB.id)).toBe(true);
    // And nothing reaches them through their own dealership.
    expect(
      (await staffB.client.from('offers').select('id').eq('dealership_id', dealerB)).data,
    ).toEqual([]);
  });
});
