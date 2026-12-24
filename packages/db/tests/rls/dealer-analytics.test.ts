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

// Dealer analytics are counted from what buyers really did, and a dealership's numbers are its own.

let ownerA: TestUser;
let staffA: TestUser;
let staffB: TestUser;
let buyer: TestUser;
let buyer2: TestUser;
let dealerA: string;
let dealerB: string;
let busy: string;
let quiet: string;

const stats = (as: TestUser, dealership = dealerA) =>
  as.client.rpc('dealer_listing_stats', { p_dealership_id: dealership });

const row = async (listing: string) =>
  (await stats(staffA)).data?.find((r) => r.listing_id === listing);

beforeAll(async () => {
  [ownerA, staffA, staffB, buyer, buyer2] = await Promise.all([
    createUser('statsowner'),
    createUser('statsstaffa'),
    createUser('statsstaffb'),
    createUser('statsbuyer'),
    createUser('statsbuyer2'),
  ]);
  dealerA = await createDealership(ownerA);
  dealerB = await createDealership(staffB);
  await addMember(dealerA, staffA, 'staff');
  ({ listingId: busy } = await createListing(ownerA, { dealershipId: dealerA }));
  ({ listingId: quiet } = await createListing(ownerA, { dealershipId: dealerA }));

  // Two buyers look at the car; one writes and asks for a test drive. The dealership's own staff
  // look as well, which doesn't count.
  for (const viewer of [buyer, buyer2, staffA])
    await viewer.client.rpc('record_listing_view', { p_listing_id: busy });
  const lead = await buyer.client.rpc('start_conversation', {
    p_listing_id: busy,
    p_body: 'Is this still available?',
  });
  const drive = await buyer.client.rpc('request_test_drive', {
    p_listing_id: busy,
    p_proposed_times: [new Date(Date.now() + 48 * 3600_000).toISOString()],
  });
  for (const result of [lead, drive]) if (result.error) throw result.error;
});
afterAll(cleanup);

describe('dealer_listing_stats', () => {
  it('counts each car’s views, inquiries and test drives', async () => {
    expect(await row(busy)).toEqual({
      listing_id: busy,
      views: 2,
      views_30d: 2,
      leads: 1,
      test_drives: 1,
      offers: 0,
    });
  });

  it('shows a car nobody has looked at as zeros, not as nothing', async () => {
    expect(await row(quiet)).toEqual({
      listing_id: quiet,
      views: 0,
      views_30d: 0,
      leads: 0,
      test_drives: 0,
      offers: 0,
    });
  });

  it('counts a thread the dealership opened once the buyer writes in it', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const { data: drive } = await buyer2.client.rpc('request_test_drive', {
      p_listing_id: listingId,
      p_proposed_times: [new Date(Date.now() + 48 * 3600_000).toISOString()],
    });
    const { data: thread } = await staffA.client.rpc('message_test_drive_buyer', {
      p_request_id: drive!,
      p_body: 'Shall we wash it for you?',
    });
    expect(await row(listingId)).toMatchObject({ leads: 0, test_drives: 1 });
    await buyer2.client.from('messages').insert({ conversation_id: thread!, body: 'Yes please.' });
    expect(await row(listingId)).toMatchObject({ leads: 1, test_drives: 1 });
    await admin.from('listings').delete().eq('id', listingId);
  });

  it('keeps older views in the total and out of the last 30 days', async () => {
    const old = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await admin
      .from('listing_views_daily')
      .insert({ listing_id: busy, day: old, views: 5 });
    expect(error).toBeNull();
    expect(await row(busy)).toMatchObject({ views: 7, views_30d: 2 });
  });

  it('is for the dealership’s own staff: another dealership, a buyer and a visitor get nothing', async () => {
    for (const user of [staffB, buyer]) {
      const result = await stats(user);
      expect(result.error?.code).toBe('P0002');
      expect(result.data).toBeNull();
    }
    const visitor = await anon().rpc('dealer_listing_stats', { p_dealership_id: dealerA });
    expect(visitor.error).not.toBeNull();
  });

  it('gives each dealership only its own cars', async () => {
    const { listingId: theirs } = await createListing(staffB, { dealershipId: dealerB });
    const mine = (await stats(staffB, dealerB)).data ?? [];
    expect(mine.map((r) => r.listing_id)).toEqual([theirs]);
    const ours = (await stats(ownerA)).data ?? [];
    expect(ours.map((r) => r.listing_id).sort()).toEqual([busy, quiet].sort());
  });

  it('closes with the dealership’s approval', async () => {
    const owner = await createUser('statssuspended');
    const dealer = await createDealership(owner);
    expect((await stats(owner, dealer)).error).toBeNull();
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', dealer);
    expect((await stats(owner, dealer)).error?.code).toBe('P0002');
  });
});
