import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  cleanup,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// Leads (a buyer's conversation with a dealership) and test drives: Dealer A's are closed to Dealer B
// and to other buyers, and the dealer-side steps are on the record.

let ownerA: TestUser;
let staffA: TestUser;
let staffB: TestUser;
let buyer: TestUser;
let otherBuyer: TestUser;
let dealerA: string;
let listingA: string;

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

beforeAll(async () => {
  [ownerA, staffA, staffB, buyer, otherBuyer] = await Promise.all([
    createUser('leadowner'),
    createUser('leadstaffa'),
    createUser('leadstaffb'),
    createUser('leadbuyer'),
    createUser('leadbuyer2'),
  ]);
  dealerA = await createDealership(ownerA);
  await createDealership(staffB);
  await addMember(dealerA, staffA, 'staff');
  ({ listingId: listingA } = await createListing(ownerA, { dealershipId: dealerA }));
});
afterAll(cleanup);

const audit = async (entityId: string) =>
  (
    await ownerA.client
      .from('dealership_audit_log')
      .select('action, summary, actor_id, actor_kind')
      .eq('entity_id', entityId)
      .order('id')
  ).data ?? [];

describe('leads', () => {
  let lead: string;

  beforeAll(async () => {
    const { data, error } = await buyer.client.rpc('start_conversation', {
      p_listing_id: listingA,
      p_body: 'Is this still available?',
    });
    if (error || !data) throw error ?? new Error('start_conversation failed');
    lead = data;
  });

  const status = async () =>
    (await staffA.client.from('conversations').select('lead_status').eq('id', lead).single()).data
      ?.lead_status;

  it('start as new and are on the dealership’s record, as coming from a buyer', async () => {
    expect(await status()).toBe('new');
    expect(await audit(lead)).toEqual([
      { action: 'lead.received', summary: 'New lead', actor_id: buyer.id, actor_kind: 'buyer' },
    ]);
  });

  it('are in progress once the dealership has answered', async () => {
    const reply = await staffA.client
      .from('messages')
      .insert({ conversation_id: lead, body: 'It is. Want to come see it?' });
    expect(reply.error).toBeNull();
    expect(await status()).toBe('in_progress');
    expect((await audit(lead)).at(-1)).toMatchObject({
      action: 'lead.status_changed',
      summary: 'Lead answered',
      actor_id: staffA.id,
      actor_kind: 'member',
    });
    // A second reply changes nothing and adds no line.
    await ownerA.client.from('messages').insert({ conversation_id: lead, body: 'Any time today.' });
    expect(await audit(lead)).toHaveLength(2);
  });

  it('count on the buyer’s message icon while the reply is unread, never on the team’s', async () => {
    const unread = async (who: TestUser) => (await who.client.rpc('unread_direct_count')).data;
    expect(await unread(buyer)).toBe(1);
    expect(await unread(staffA)).toBe(0);
    await buyer.client.rpc('mark_conversation_read', { p_conversation_id: lead });
    expect(await unread(buyer)).toBe(0);
  });

  it('can be marked won or lost by the dealership’s staff, and by nobody else', async () => {
    for (const stranger of [buyer, otherBuyer, staffB]) {
      const { error } = await stranger.client.rpc('set_lead_status', {
        p_conversation_id: lead,
        p_status: 'lost',
      });
      expect(error?.code).toBe('P0002');
    }
    // Not by writing the column directly, either.
    for (const writer of [buyer, staffA]) {
      const direct = await writer.client
        .from('conversations')
        .update({ lead_status: 'won' })
        .eq('id', lead);
      expect(direct.error?.code).toBe('42501');
    }
    expect(await status()).toBe('in_progress');

    const won = await staffA.client.rpc('set_lead_status', {
      p_conversation_id: lead,
      p_status: 'won',
    });
    expect(won.error).toBeNull();
    expect(await status()).toBe('won');
    expect((await audit(lead)).at(-1)).toMatchObject({
      action: 'lead.status_changed',
      summary: 'Lead marked won',
      actor_id: staffA.id,
    });
  });

  it('are closed to another dealership and to other buyers', async () => {
    for (const stranger of [staffB, otherBuyer]) {
      expect(
        (await stranger.client.from('conversations').select('id').eq('id', lead)).data,
      ).toEqual([]);
      expect(
        (await stranger.client.from('messages').select('id').eq('conversation_id', lead)).data,
      ).toEqual([]);
      const post = await stranger.client
        .from('messages')
        .insert({ conversation_id: lead, body: 'Buy from us instead' });
      expect(post.error?.code).toBe('42501');
    }
    // The buyer and both of A's people see the whole thread.
    for (const member of [buyer, staffA, ownerA]) {
      const { data } = await member.client
        .from('messages')
        .select('id')
        .eq('conversation_id', lead);
      expect(data).toHaveLength(3);
    }
  });

  it('do not let a buyer open a second thread about the same car', async () => {
    const again = await buyer.client.rpc('start_conversation', {
      p_listing_id: listingA,
      p_body: 'One more question.',
    });
    expect(again.data).toBe(lead);
    const { count } = await admin
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('listing_id', listingA)
      .eq('created_by', buyer.id);
    expect(count).toBe(1);
  });
});

describe('test drives', () => {
  const request = async (as: TestUser, listingId = listingA, hours = 50) => {
    const { data, error } = await as.client.rpc('request_test_drive', {
      p_listing_id: listingId,
      p_proposed_times: [inHours(hours), inHours(hours + 24)],
      p_note: 'After work if possible.',
    });
    if (error || !data) throw error ?? new Error('request_test_drive failed');
    return data;
  };
  const row = async (id: string) =>
    (
      await buyer.client
        .from('test_drive_requests')
        .select('status, confirmed_time, dealer_note')
        .eq('id', id)
        .single()
    ).data;

  it('can be confirmed, moved, and the buyer is told each time', async () => {
    const id = await request(buyer);
    const first = inHours(50);
    const confirm = await staffA.client.rpc('respond_test_drive', {
      p_request_id: id,
      p_confirm: true,
      p_time: first,
      p_note: 'Ask for Chris at the front desk.',
    });
    expect(confirm.error).toBeNull();

    const moved = inHours(75);
    const reschedule = await ownerA.client.rpc('reschedule_test_drive', {
      p_request_id: id,
      p_time: moved,
      p_note: 'The car is at our other lot that morning.',
    });
    expect(reschedule.error).toBeNull();
    const after = await row(id);
    expect(after?.status).toBe('confirmed');
    expect(new Date(after!.confirmed_time!).toISOString()).toBe(moved);
    expect(after?.dealer_note).toBe('The car is at our other lot that morning.');

    const { data: notes } = await buyer.client
      .from('notifications')
      .select('data')
      .eq('type', 'test_drive_confirmed')
      .eq('data->>test_drive_id', id)
      .order('created_at');
    expect(notes).toHaveLength(2);
    expect(notes?.[1]?.data).toMatchObject({ rescheduled: true });

    expect((await audit(id)).map((r) => r.action)).toEqual([
      'test_drive.requested',
      'test_drive.confirmed',
      'test_drive.rescheduled',
    ]);
    expect((await audit(id))[0]).toMatchObject({ actor_id: buyer.id, actor_kind: 'buyer' });
  });

  it('can only be moved by the dealership, only when confirmed, and only forward in time', async () => {
    const id = await request(otherBuyer, listingA, 120);
    // Not confirmed yet.
    const early = await staffA.client.rpc('reschedule_test_drive', {
      p_request_id: id,
      p_time: inHours(130),
    });
    expect(early.error?.code).toBe('P0001');
    await staffA.client.rpc('respond_test_drive', {
      p_request_id: id,
      p_confirm: true,
      p_time: inHours(120),
    });
    for (const stranger of [otherBuyer, buyer, staffB]) {
      const { error } = await stranger.client.rpc('reschedule_test_drive', {
        p_request_id: id,
        p_time: inHours(140),
      });
      expect(error?.code).toBe('P0002');
    }
    const past = await staffA.client.rpc('reschedule_test_drive', {
      p_request_id: id,
      p_time: inHours(-2),
    });
    expect(past.error?.code).toBe('22023');
  });

  it('can only be moved so many times an hour by one person: every move tells the buyer', async () => {
    const mover = await createUser('leadmover');
    await addMember(dealerA, mover, 'staff');
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(buyer, listingId, 400);
    await mover.client.rpc('respond_test_drive', {
      p_request_id: id,
      p_confirm: true,
      p_time: inHours(400),
    });
    const move = (step: number) =>
      mover.client.rpc('reschedule_test_drive', { p_request_id: id, p_time: inHours(401 + step) });
    for (let step = 0; step < 12; step++) expect((await move(step)).error).toBeNull();
    expect((await move(12)).error?.message).toMatch(/rate limit/i);
    // The limit is the person's, not the dealership's: a colleague can still move it.
    const colleague = await staffA.client.rpc('reschedule_test_drive', {
      p_request_id: id,
      p_time: inHours(420),
    });
    expect(colleague.error).toBeNull();
  });

  it('cannot be double-booked on the same car', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const a = await request(buyer, listingId, 200);
    const b = await request(otherBuyer, listingId, 300);
    const at = inHours(200);
    await staffA.client.rpc('respond_test_drive', { p_request_id: a, p_confirm: true, p_time: at });
    const clash = await staffA.client.rpc('respond_test_drive', {
      p_request_id: b,
      p_confirm: true,
      p_time: at,
    });
    expect(clash.error?.code).toBe('23P01');
    await staffA.client.rpc('respond_test_drive', {
      p_request_id: b,
      p_confirm: true,
      p_time: inHours(300),
    });
    const move = await staffA.client.rpc('reschedule_test_drive', { p_request_id: b, p_time: at });
    expect(move.error?.code).toBe('23P01');
  });

  it('are closed to another dealership and to other buyers', async () => {
    const id = await request(
      buyer,
      (await createListing(ownerA, { dealershipId: dealerA })).listingId,
    );
    for (const stranger of [staffB, otherBuyer]) {
      expect(
        (await stranger.client.from('test_drive_requests').select('id').eq('id', id)).data,
      ).toEqual([]);
      const respond = await stranger.client.rpc('respond_test_drive', {
        p_request_id: id,
        p_confirm: false,
      });
      expect(respond.error?.code).toBe('P0002');
    }
    expect(
      (await staffA.client.from('test_drive_requests').select('id').eq('id', id)).data,
    ).toHaveLength(1);
  });
});
