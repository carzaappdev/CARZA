import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admin,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

let reporter: TestUser;
let seller: TestUser;

beforeAll(async () => {
  [reporter, seller] = await Promise.all([createUser('reporter'), createUser('rseller')]);
});
afterAll(cleanup);

describe('reports', () => {
  it('snapshot the reported content and only the reporter (or an admin) can read them', async () => {
    const { listingId } = await createListing(seller);
    const { error } = await reporter.client.from('reports').insert({
      target_type: 'listing',
      target_id: listingId,
      reason: 'scam',
      details: 'Asked for gift cards',
    });
    expect(error).toBeNull();

    const { data } = await reporter.client
      .from('reports')
      .select('target_snapshot, status')
      .eq('target_id', listingId)
      .single();
    expect(data?.status).toBe('open');
    expect((data?.target_snapshot as { price_cents: number }).price_cents).toBe(1_500_000);
    expect(
      (await seller.client.from('reports').select('*').eq('target_id', listingId)).data,
    ).toEqual([]);
  });

  it('are one per member for each thing', async () => {
    const { listingId } = await createListing(seller);
    const report = async (as: TestUser) =>
      (
        await as.client
          .from('reports')
          .insert({ target_type: 'listing', target_id: listingId, reason: 'spam' })
      ).error?.code;
    expect(await report(reporter)).toBeUndefined();
    expect(await report(reporter)).toBe('23505');
    expect(await report(await createUser('reporter2'))).toBeUndefined();
  });

  it('tell every Carza admin but the one who made it, once for each reason until it is dealt with', async () => {
    const [boss, colleague, another, third, fourth] = await Promise.all([
      createCarzaAdmin('rboss'),
      createCarzaAdmin('rcolleague'),
      createUser('reporter3'),
      createUser('reporter4'),
      createUser('reporter5'),
    ]);
    const { data: post } = await seller.client
      .from('posts')
      .insert({ body: 'Followers for sale' })
      .select('id')
      .single();
    const postId = post!.id;
    const report = async (as: TestUser, reason: 'spam' | 'scam' = 'spam') => {
      const { error } = await as.client
        .from('reports')
        .insert({ target_type: 'post', target_id: postId, reason });
      if (error) throw error;
    };
    const alerts = async (who: TestUser) =>
      (
        await who.client
          .from('notifications')
          .select('data')
          .eq('type', 'report_received')
          .order('created_at')
      ).data?.map((n) => n.data);
    // The kind of thing and the reason, and nothing that says who reported it.
    const alert = (reason: string) => ({ target_type: 'post', reason });

    await report(reporter);
    expect(await alerts(boss)).toEqual([alert('spam')]);
    expect(await alerts(colleague)).toEqual([alert('spam')]);

    // The same again is on its card in the queue. For another reason it is news.
    await report(another);
    expect(await alerts(boss)).toHaveLength(1);
    await report(colleague, 'scam');
    expect(await alerts(boss)).toEqual([alert('spam'), alert('scam')]);
    expect(await alerts(colleague)).toEqual([alert('spam')]);

    // Once those are closed, so is the first reason.
    await boss.client.from('reports').update({ status: 'dismissed' }).eq('target_id', postId);
    await report(third);
    await report(fourth);
    expect(await alerts(boss)).toHaveLength(3);

    for (const who of [reporter, another, third, fourth, seller])
      expect(await alerts(who)).toEqual([]);
  });

  it("can't target content the reporter can't see", async () => {
    const { listingId } = await createListing(seller, { status: 'draft' });
    const { error } = await reporter.client
      .from('reports')
      .insert({ target_type: 'listing', target_id: listingId, reason: 'spam' });
    expect(error?.code).toBe('42501');
  });

  it('a dealership can be reported, with a copy of what its page said; its team never sees the report', async () => {
    const owner = await createUser('rdealer');
    const dealershipId = await createDealership(owner);
    try {
      const { error } = await reporter.client.from('reports').insert({
        target_type: 'dealership',
        target_id: dealershipId,
        reason: 'misleading',
        details: 'The car on the lot was not the car in the listing.',
      });
      expect(error).toBeNull();

      const page = await admin
        .from('dealerships')
        .select('name, slug, phone')
        .eq('id', dealershipId)
        .single();
      const { data } = await reporter.client
        .from('reports')
        .select('target_snapshot, status')
        .eq('target_type', 'dealership')
        .eq('target_id', dealershipId)
        .single();
      expect(data?.status).toBe('open');
      expect(data?.target_snapshot).toMatchObject({
        name: page.data?.name,
        slug: page.data?.slug,
        phone: page.data?.phone,
      });
      expect(
        (await owner.client.from('reports').select('id').eq('target_id', dealershipId)).data,
      ).toEqual([]);
    } finally {
      // A report outlives its reporter's account, so this one is removed by hand.
      await admin
        .from('reports')
        .delete()
        .eq('target_type', 'dealership')
        .eq('target_id', dealershipId);
    }
  });

  it("not a dealership Carza hasn't approved: nobody outside its team can see it", async () => {
    const owner = await createUser('rpending');
    const pending = await createDealership(owner, { verified: false });
    const { error } = await reporter.client
      .from('reports')
      .insert({ target_type: 'dealership', target_id: pending, reason: 'scam' });
    expect(error?.code).toBe('42501');
  });

  it("reporters can't resolve their own reports", async () => {
    const { listingId } = await createListing(seller);
    await reporter.client
      .from('reports')
      .insert({ target_type: 'listing', target_id: listingId, reason: 'spam' });
    const { data } = await reporter.client
      .from('reports')
      .update({ status: 'resolved' })
      .eq('target_id', listingId)
      .select();
    expect(data).toEqual([]);
  });
});

describe('rate limits (enforced in the database)', () => {
  it('cap messages per minute even when calling the API directly', async () => {
    const { listingId } = await createListing(seller);
    const { data: convId } = await reporter.client.rpc('start_conversation', {
      p_listing_id: listingId,
      p_body: 'hi',
    });
    // The per-minute window is aligned to the clock; 61 attempts guarantee one window exceeds 30
    // even if the loop crosses a minute boundary.
    let lastError: { code?: string } | null = null;
    for (let i = 0; i < 61 && !lastError; i++) {
      const { error } = await reporter.client
        .from('messages')
        .insert({ conversation_id: convId!, body: `msg ${i}` });
      lastError = error;
    }
    expect(lastError?.code).toBe('CZ429');
  });

  it('cap private listing creation per day', async () => {
    const prolific = await createUser('prolific');
    const results: (string | undefined)[] = [];
    // Each car is removed once added, so the five-cars-at-a-time cap never comes into it: what stops
    // the eleventh is the daily allowance of ten new listings.
    for (let i = 0; i < 11; i++) {
      results.push(
        await createListing(prolific, { status: 'removed' }).then(
          () => undefined,
          (e: { code?: string }) => e.code,
        ),
      );
    }
    expect(results.slice(0, 10).every((r) => r === undefined)).toBe(true);
    expect(results[10]).toBe('CZ429');
  });
});
