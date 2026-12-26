import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  cleanup,
  createDealership,
  createCarzaAdmin,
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
let dealerB: string;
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
  dealerB = await createDealership(staffB);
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

const request = async (as: TestUser, listingId = listingA, hours = 50) => {
  const { data, error } = await as.client.rpc('request_test_drive', {
    p_listing_id: listingId,
    p_proposed_times: [inHours(hours), inHours(hours + 24)],
    p_note: 'After work if possible.',
  });
  if (error || !data) throw error ?? new Error('request_test_drive failed');
  return data;
};

describe('writing to the buyer of a test drive', () => {
  // A buyer of its own: one person can ask for five test drives an hour.
  let asker: TestUser;
  beforeAll(async () => {
    asker = await createUser('leadasker');
  });

  const write = (as: TestUser, requestId: string, body = 'Shall we wash it for you?') =>
    as.client.rpc('message_test_drive_buyer', { p_request_id: requestId, p_body: body });

  it('opens their thread about the car, as a lead the dealership has answered', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(asker, listingId);
    const { data: thread, error } = await write(staffA, id);
    expect(error).toBeNull();

    // The buyer's own thread: they read it, and answer it.
    const mine = await asker.client
      .from('conversations')
      .select('created_by, listing_id, dealership_id, lead_status')
      .eq('id', thread!)
      .single();
    expect(mine.data).toEqual({
      created_by: asker.id,
      listing_id: listingId,
      dealership_id: dealerA,
      lead_status: 'in_progress',
    });
    const answer = await asker.client
      .from('messages')
      .insert({ conversation_id: thread!, body: 'Yes please.' });
    expect(answer.error).toBeNull();
    const { data: messages } = await staffA.client
      .from('messages')
      .select('sender_id, body')
      .eq('conversation_id', thread!)
      .order('created_at');
    expect(messages).toEqual([
      { sender_id: staffA.id, body: 'Shall we wash it for you?' },
      { sender_id: asker.id, body: 'Yes please.' },
    ]);
    const { data: told } = await asker.client
      .from('notifications')
      .select('data')
      .eq('type', 'new_message')
      .eq('data->>conversation_id', thread!);
    expect(told).toEqual([
      { data: expect.objectContaining({ to_dealer: false, preview: 'Shall we wash it for you?' }) },
    ]);
    // On the record as the dealership's doing, not as a buyer writing in.
    expect(await audit(thread!)).toEqual([
      {
        action: 'lead.opened',
        summary: 'Buyer messaged',
        actor_id: staffA.id,
        actor_kind: 'member',
      },
    ]);

    // There is one thread per buyer and car, whoever writes next and from where.
    expect((await write(ownerA, id, 'It will be out front.')).data).toBe(thread);
    const again = await asker.client.rpc('start_conversation', {
      p_listing_id: listingId,
      p_body: 'Thank you.',
    });
    expect(again.data).toBe(thread);
    // Another buyer, and another dealership, see none of it.
    for (const stranger of [otherBuyer, staffB])
      expect(
        (await stranger.client.from('messages').select('id').eq('conversation_id', thread!)).data,
      ).toEqual([]);
  });

  it('goes into the thread the buyer already has', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const { data: thread } = await asker.client.rpc('start_conversation', {
      p_listing_id: listingId,
      p_body: 'Can I see it?',
    });
    const id = await request(asker, listingId);
    expect((await write(staffA, id)).data).toBe(thread);
    expect((await audit(thread!)).map((r) => r.summary)).toEqual(['New lead', 'Lead answered']);
  });

  it('is for the dealership’s own team, and never leaves an empty thread', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(asker, listingId);
    for (const stranger of [staffB, asker, otherBuyer])
      expect((await write(stranger, id)).error?.code).toBe('P0002');
    expect((await write(staffA, id, '   ')).error?.code).toBe('23514');
    const { count } = await admin
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('listing_id', listingId);
    expect(count).toBe(0);
  });

  it('stops once Carza has suspended the buyer or the dealership', async () => {
    const carza = await createCarzaAdmin('leadcarza');
    const gone = await createUser('leadgone');
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(gone, listingId);
    await carza.client.rpc('suspend_member', { p_user_id: gone.id, p_reason: 'A test' });
    expect((await write(staffA, id)).error?.code).toBe('P0001');

    const { listingId: listingB } = await createListing(staffB, { dealershipId: dealerB });
    const other = await request(asker, listingB);
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', dealerB);
    expect((await write(staffB, other)).error?.code).toBe('P0002');
    await admin.from('dealerships').update({ verification_status: 'verified' }).eq('id', dealerB);
  });
});

describe('test drives', () => {
  it('tell both sides which car and when, and the dealership who', async () => {
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(otherBuyer, listingId);
    const alerts = async (to: TestUser, type: 'test_drive_requested' | 'test_drive_confirmed') =>
      (
        await to.client
          .from('notifications')
          .select('data')
          .eq('type', type)
          .eq('data->>test_drive_id', id)
          .order('created_at')
      ).data?.map((n) => n.data as Record<string, unknown>) ?? [];

    const [asked] = await alerts(staffA, 'test_drive_requested');
    expect(asked).toMatchObject({
      to_dealer: true,
      dealership_id: dealerA,
      time_zone: 'America/Chicago',
      // Who asked, by id: the name is looked up when the alert is shown.
      actor_id: otherBuyer.id,
    });
    expect(asked?.car).toMatch(/^\d{4} \S+ \S/);
    expect(asked?.proposed_times).toHaveLength(2);
    expect(asked).not.toHaveProperty('confirmed_time');

    const at = inHours(50);
    await staffA.client.rpc('respond_test_drive', {
      p_request_id: id,
      p_confirm: true,
      p_time: at,
    });
    await staffA.client.rpc('reschedule_test_drive', { p_request_id: id, p_time: inHours(60) });
    const [confirmed, moved] = await alerts(otherBuyer, 'test_drive_confirmed');
    expect(confirmed).toMatchObject({ to_dealer: false, car: asked?.car });
    expect(new Date(confirmed?.confirmed_time as string).toISOString()).toBe(at);
    expect(moved).toMatchObject({ rescheduled: true, car: asked?.car });
    expect(confirmed).not.toHaveProperty('actor_id');
  });

  it('leave no alert about a buyer Carza has suspended', async () => {
    const gone = await createUser('leadsuspended');
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(gone, listingId);
    const alerts = async () =>
      (await staffA.client.from('notifications').select('id').eq('data->>test_drive_id', id)).data;
    expect(await alerts()).toHaveLength(1);
    const carza = await createCarzaAdmin('leadcarza2');
    await carza.client.rpc('suspend_member', { p_user_id: gone.id, p_reason: 'A test' });
    expect(await alerts()).toEqual([]);
  });

  it('can’t be put decades away by a year typed wrong', async () => {
    const asker = await createUser('leadfaroff');
    const { listingId } = await createListing(ownerA, { dealershipId: dealerA });
    const id = await request(asker, listingId);
    const far = new Date(Date.now() + 36 * 365 * 86_400_000).toISOString();
    const confirm = { p_request_id: id, p_confirm: true };
    expect(
      (await staffA.client.rpc('respond_test_drive', { ...confirm, p_time: far })).error?.code,
    ).toBe('23514');
    expect(
      (await staffA.client.rpc('respond_test_drive', { ...confirm, p_time: inHours(50) })).error,
    ).toBeNull();
    expect(
      (await staffA.client.rpc('reschedule_test_drive', { p_request_id: id, p_time: far })).error
        ?.code,
    ).toBe('23514');
  });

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
