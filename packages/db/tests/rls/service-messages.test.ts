import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  addServiceShop,
  admin,
  anon,
  cleanup,
  createDealership,
  createListing,
  createServiceShop,
  createUser,
  setServiceShop,
  type TestUser,
} from './helpers';

// Messages between a member and a service shop. A thread is between one member and the shop's whole
// team; the team reads and answers while Carza approves of the SHOP (whatever the business's standing
// as a dealer); a shop that has only paused its listing keeps the threads it has; and a business's car
// leads and its shop's threads never mix.

type Client = TestUser['client'];

let member: TestUser;
let otherMember: TestUser;
/** `shop`: approved and listed, sells no cars, with an owner, an admin and a member of staff. */
let owner: TestUser;
let shopAdmin: TestUser;
let staff: TestUser;
let shop: string;
let shopName: string;
/** `rival`: another approved shop. */
let rivalOwner: TestUser;
/** `dealer`: an approved dealership that runs no shop. */
let dealerStaff: TestUser;

/** The member's thread with `shop`, opened once for the tests that only read it. */
let thread: string;

const start = (as: Client, shopId: string, body = 'Do you take walk-ins?') =>
  as.rpc('start_service_conversation', { p_dealership_id: shopId, p_body: body });

const post = (as: Client, conversationId: string, body: string) =>
  as.from('messages').insert({ conversation_id: conversationId, body }).select('id').single();

/** What `as` can read of a thread: the conversation row, and its messages. */
const reads = async (as: Client, conversationId: string) => ({
  conversation:
    (await as.from('conversations').select('id').eq('id', conversationId)).data?.length ?? 0,
  messages:
    (await as.from('messages').select('id').eq('conversation_id', conversationId)).data?.length ??
    0,
});

const NOTHING = { conversation: 0, messages: 0 };

/** The unread "new message" notification `user` holds for a thread, if any (there is at most one). */
const notice = async (user: TestUser, conversationId: string) =>
  (
    await user.client
      .from('notifications')
      .select('type, data')
      .eq('type', 'new_message')
      .eq('data->>conversation_id', conversationId)
      .is('read_at', null)
      .maybeSingle()
  ).data;

beforeAll(async () => {
  [member, otherMember, owner, shopAdmin, staff, rivalOwner, dealerStaff] = await Promise.all([
    createUser('msgmember'),
    createUser('msgother'),
    createUser('msgowner'),
    createUser('msgadmin'),
    createUser('msgstaff'),
    createUser('msgrival'),
    createUser('msgdealer'),
  ]);
  [shop] = await Promise.all([
    createServiceShop(owner),
    createServiceShop(rivalOwner),
    createDealership(dealerStaff),
  ]);
  await Promise.all([addMember(shop, shopAdmin, 'admin'), addMember(shop, staff, 'staff')]);
  const { data: listing } = await admin
    .from('service_shops')
    .select('name')
    .eq('dealership_id', shop)
    .single();
  shopName = listing?.name ?? '';

  const { data, error } = await start(member.client, shop, 'Can you fix a dented door?');
  if (error || !data) throw error ?? new Error('start_service_conversation failed');
  thread = data;
});
afterAll(cleanup);

describe('writing to a shop', () => {
  it('opens one thread per member per shop, and continues it the next time', async () => {
    const again = await start(member.client, shop, 'And a cracked bumper?');
    expect(again.error).toBeNull();
    expect(again.data).toBe(thread);
    const { data: rows } = await admin
      .from('conversations')
      .select('id, dealership_id, service_shop_id, listing_id, created_by')
      .eq('service_shop_id', shop)
      .eq('created_by', member.id);
    // One row: with the business (so the team's inbox works as for a lead), marked as the shop's, and
    // about no car.
    expect(rows).toEqual([
      {
        id: thread,
        dealership_id: shop,
        service_shop_id: shop,
        listing_id: null,
        created_by: member.id,
      },
    ]);
    expect((await reads(member.client, thread)).messages).toBe(2);
  });

  it('needs someone to be signed in', async () => {
    const { data, error } = await start(anon(), shop);
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it('gives the same answer for a shop that does not exist, waits, is paused or is suspended', async () => {
    const hidden = await createUser('msghidden');
    const waiting = await createServiceShop(hidden, { status: 'pending' });
    const asker = await createUser('msgasker');
    const refused = async (shopId: string) => (await start(asker.client, shopId)).error;

    const missing = await refused(randomUUID());
    expect(missing?.code).toBe('P0002');
    for (const [status, paused] of [
      ['pending', false],
      ['needs_info', false],
      ['rejected', false],
      ['suspended', false],
      ['verified', true],
    ] as const) {
      await setServiceShop(waiting, status, paused);
      const error = await refused(waiting);
      expect(error?.code, `${status}${paused ? ', paused' : ''}`).toBe('P0002');
      // Word for word what a shop that isn't there gets: an id can't be probed.
      expect(error?.message).toBe(missing?.message);
    }
    expect(
      (await admin.from('conversations').select('id').eq('created_by', asker.id)).data,
    ).toEqual([]);
  });

  it('is not for the shop’s own team', async () => {
    for (const teammate of [owner, shopAdmin, staff]) {
      const { data, error } = await start(teammate.client, shop);
      expect(data).toBeNull();
      expect(error?.code).toBe('P0001');
    }
  });
});

describe('who is in a thread', () => {
  it('the member and the shop’s whole team read it and write in it', async () => {
    for (const person of [member, owner, shopAdmin, staff]) {
      const seen = await reads(person.client, thread);
      expect(seen.conversation, person.email).toBe(1);
      expect(seen.messages, person.email).toBeGreaterThan(0);
    }
    expect((await post(staff.client, thread, 'We can. Bring it by any weekday.')).error).toBeNull();
    expect((await post(member.client, thread, 'Thursday morning then.')).error).toBeNull();
    // Reading as the team marks it read for the team as a whole.
    expect(
      (await owner.client.rpc('mark_conversation_read', { p_conversation_id: thread })).error,
    ).toBeNull();
    const { data: row } = await admin
      .from('conversations')
      .select('dealership_last_read_at, last_message_at')
      .eq('id', thread)
      .single();
    expect(row?.dealership_last_read_at).not.toBeNull();
    expect(row!.dealership_last_read_at! >= row!.last_message_at).toBe(true);
  });

  it('nobody else does: not another member, another shop, a dealership or a visitor', async () => {
    for (const stranger of [otherMember, rivalOwner, dealerStaff]) {
      expect(await reads(stranger.client, thread), stranger.email).toEqual(NOTHING);
      const sent = await post(stranger.client, thread, 'Let me in');
      expect(sent.error?.code, stranger.email).toBe('42501');
      expect(
        (await stranger.client.rpc('mark_conversation_read', { p_conversation_id: thread })).error
          ?.code,
        stranger.email,
      ).toBe('P0002');
    }
    expect(await reads(anon(), thread)).toEqual(NOTHING);
    expect((await post(anon(), thread, 'Let me in')).error).not.toBeNull();
  });

  it('a shop thread is not a car lead: its status cannot be set', async () => {
    const { error } = await staff.client.rpc('set_lead_status', {
      p_conversation_id: thread,
      p_status: 'won',
    });
    expect(error?.code).toBe('P0002');
    const { data: row } = await admin
      .from('conversations')
      .select('lead_status')
      .eq('id', thread)
      .single();
    expect(row?.lead_status).not.toBe('won');
  });
});

describe('a member’s own threads with shops', () => {
  it('are theirs alone, named for the shop, and say whether it is listed and takes messages', async () => {
    const { data: mine } = await member.client.rpc('my_service_threads');
    expect(mine).toHaveLength(1);
    expect(mine?.[0]).toMatchObject({
      conversation_id: thread,
      shop_id: shop,
      shop_name: shopName,
      listed: true,
      open: true,
    });
    expect(mine?.[0]?.shop_slug).toMatch(/^[a-z0-9-]+$/);

    // Nothing for someone who has no thread, and nothing for the team about threads they didn't start.
    for (const other of [otherMember, owner, staff, rivalOwner])
      expect((await other.client.rpc('my_service_threads')).data, other.email).toEqual([]);
    expect((await anon().rpc('my_service_threads')).data ?? []).toEqual([]);
  });

  it('can be narrowed to one, and never to someone else’s', async () => {
    const one = await member.client.rpc('my_service_threads', { p_conversation_id: thread });
    expect(one.data?.map((t) => t.conversation_id)).toEqual([thread]);
    for (const other of [otherMember, owner, staff]) {
      const peek = await other.client.rpc('my_service_threads', { p_conversation_id: thread });
      expect(peek.data, other.email).toEqual([]);
    }
    const none = await member.client.rpc('my_service_threads', {
      p_conversation_id: randomUUID(),
    });
    expect(none.data).toEqual([]);
  });
});

describe('when a shop pauses its listing, or loses its approval', () => {
  it('paused: the threads it has carry on both ways, and nobody new can write', async () => {
    await setServiceShop(shop, 'verified', true);
    try {
      expect((await post(member.client, thread, 'Still on for Thursday?')).error).toBeNull();
      expect((await post(staff.client, thread, 'Yes, see you then.')).error).toBeNull();
      expect((await reads(owner.client, thread)).conversation).toBe(1);
      // The member can't read the listing any more, but the thread still says who it is with.
      expect(
        (await member.client.from('service_shops').select('name').eq('dealership_id', shop)).data,
      ).toEqual([]);
      const { data: mine } = await member.client.rpc('my_service_threads');
      expect(mine?.[0]).toMatchObject({ shop_name: shopName, listed: false, open: true });
      // Someone who has no thread with it yet can't start one.
      expect((await start(otherMember.client, shop)).error?.code).toBe('P0002');
    } finally {
      await setServiceShop(shop, 'verified', false);
    }
  });

  it('not approved: the team can no longer read it, the member’s message is refused, and the thread keeps its name', async () => {
    for (const status of ['suspended', 'rejected', 'needs_info', 'pending'] as const) {
      await setServiceShop(shop, status);
      try {
        for (const teammate of [owner, shopAdmin, staff]) {
          expect(await reads(teammate.client, thread), `${status} ${teammate.email}`).toEqual(
            NOTHING,
          );
          expect((await post(teammate.client, thread, 'Hello?')).error?.code, status).toBe('42501');
        }
        // The member still has their side of it, but nothing new reaches a team that can't read it.
        expect((await reads(member.client, thread)).conversation, status).toBe(1);
        const sent = await post(member.client, thread, 'Hello?');
        expect(sent.error?.code, status).toBe('P0001');
        const { data: mine } = await member.client.rpc('my_service_threads');
        expect(mine?.[0], status).toMatchObject({
          conversation_id: thread,
          shop_name: shopName,
          listed: false,
          open: false,
        });
      } finally {
        await setServiceShop(shop, 'verified');
      }
    }
    // Approved again: everything is back.
    expect((await reads(staff.client, thread)).conversation).toBe(1);
    expect((await post(member.client, thread, 'Back again.')).error).toBeNull();
  });
});

describe('a dealership that also runs a shop', () => {
  let bothOwner: TestUser;
  let bothStaff: TestUser;
  let both: string;
  let lead: string;
  let shopThread: string;

  beforeAll(async () => {
    [bothOwner, bothStaff] = await Promise.all([createUser('msgboth'), createUser('msgbothstaff')]);
    both = await createDealership(bothOwner);
    await Promise.all([addMember(both, bothStaff, 'staff'), addServiceShop(both)]);
    const { listingId } = await createListing(bothOwner, { dealershipId: both });
    const car = await member.client.rpc('start_conversation', {
      p_listing_id: listingId,
      p_body: 'Is this car still for sale?',
    });
    const service = await start(member.client, both, 'Can you repaint a fender?');
    if (!car.data || !service.data) throw car.error ?? service.error ?? new Error('no threads');
    lead = car.data;
    shopThread = service.data;
  });

  const dealerStatus = async (status: 'verified' | 'suspended') => {
    const { error } = await admin
      .from('dealerships')
      .update({ verification_status: status })
      .eq('id', both);
    if (error) throw error;
  };

  it('keeps its car leads and its shop’s threads as two different things', async () => {
    expect(lead).not.toBe(shopThread);
    const { data: rows } = await admin
      .from('conversations')
      .select('id, service_shop_id, listing_id')
      .in('id', [lead, shopThread]);
    const byId = new Map(rows?.map((r) => [r.id, r]));
    expect(byId.get(lead)?.service_shop_id).toBeNull();
    expect(byId.get(lead)?.listing_id).not.toBeNull();
    expect(byId.get(shopThread)?.service_shop_id).toBe(both);
    expect(byId.get(shopThread)?.listing_id).toBeNull();
    // Its staff read both while Carza approves of both.
    expect((await reads(bothStaff.client, lead)).conversation).toBe(1);
    expect((await reads(bothStaff.client, shopThread)).conversation).toBe(1);
    // A lead's status can be set; the shop thread's cannot.
    expect(
      (
        await bothStaff.client.rpc('set_lead_status', {
          p_conversation_id: lead,
          p_status: 'in_progress',
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await bothStaff.client.rpc('set_lead_status', {
          p_conversation_id: shopThread,
          p_status: 'in_progress',
        })
      ).error?.code,
    ).toBe('P0002');
  });

  it('with only its shop suspended: the shop’s threads close, the car leads stay open', async () => {
    await setServiceShop(both, 'suspended');
    try {
      expect(await reads(bothStaff.client, shopThread)).toEqual(NOTHING);
      expect((await reads(bothStaff.client, lead)).conversation).toBe(1);
      expect((await post(member.client, shopThread, 'Hello?')).error?.code).toBe('P0001');
      expect((await post(member.client, lead, 'Still interested.')).error).toBeNull();
    } finally {
      await setServiceShop(both, 'verified');
    }
  });

  it('with only the dealership suspended: the car leads close, the shop’s threads stay open', async () => {
    await dealerStatus('suspended');
    try {
      expect(await reads(bothStaff.client, lead)).toEqual(NOTHING);
      expect((await reads(bothStaff.client, shopThread)).conversation).toBe(1);
      expect((await post(member.client, lead, 'Hello?')).error?.code).toBe('P0001');
      expect((await post(member.client, shopThread, 'About that fender.')).error).toBeNull();
      expect((await post(bothStaff.client, shopThread, 'Yes, we can.')).error).toBeNull();
    } finally {
      await dealerStatus('verified');
    }
  });
});

describe('telling people, and keeping the record', () => {
  it('a member’s message tells the whole team; the team’s answer tells the member', async () => {
    const asker = await createUser('msgnotify');
    const { data: id } = await start(asker.client, shop, 'How much for a full respray?');
    expect(id).toBeTruthy();
    const conversationId = id!;

    for (const teammate of [owner, shopAdmin, staff]) {
      const told = await notice(teammate, conversationId);
      expect(told?.data, teammate.email).toMatchObject({
        conversation_id: conversationId,
        dealership_id: shop,
        // The name on the listing, and which kind of thread: the app opens the shop's inbox.
        dealership_name: shopName,
        kind: 'service',
        to_dealer: true,
        preview: 'How much for a full respray?',
      });
      expect(told?.data).not.toHaveProperty('listing_id');
    }
    // The person who wrote is not told about their own message.
    expect(await notice(asker, conversationId)).toBeNull();

    expect((await post(staff.client, conversationId, 'From $2,400.')).error).toBeNull();
    const answer = await notice(asker, conversationId);
    expect(answer?.data).toMatchObject({
      conversation_id: conversationId,
      dealership_id: shop,
      dealership_name: shopName,
      kind: 'service',
      to_dealer: false,
      // The team answers as the shop, under the name on its listing.
      sender_name: shopName,
      preview: 'From $2,400.',
    });
    // It counts on the member's message icon, and never on the team's.
    expect((await asker.client.rpc('unread_direct_count')).data).toBe(1);
    expect((await owner.client.rpc('unread_direct_count')).data).toBe(0);
    // Nobody outside the thread hears of it.
    for (const stranger of [otherMember, rivalOwner, dealerStaff])
      expect(await notice(stranger, conversationId), stranger.email).toBeNull();
  });

  it('whoever started a thread is the customer in it, even after joining the shop’s team', async () => {
    const regular = await createUser('msgregular');
    const { data: id } = await start(regular.client, shop, 'Do you have a loaner car?');
    const conversationId = id!;
    await owner.client.rpc('mark_conversation_read', { p_conversation_id: conversationId });
    const readAt = async () =>
      (
        await admin
          .from('conversations')
          .select('dealership_last_read_at, lead_status')
          .eq('id', conversationId)
          .single()
      ).data;
    const before = await readAt();

    // The shop hires them. In their own thread they are still the one asking.
    await addMember(shop, regular, 'staff');
    expect(
      (await post(regular.client, conversationId, 'Still wondering about that loaner.')).error,
    ).toBeNull();

    const told = await notice(owner, conversationId);
    expect(told?.data).toMatchObject({
      to_dealer: true,
      preview: 'Still wondering about that loaner.',
    });
    // Sent under their own name, not the shop's, and it neither answers the inquiry nor marks it read.
    expect((told?.data as { sender_name?: string }).sender_name).not.toBe(shopName);
    expect(await readAt()).toEqual(before);
    expect(await notice(regular, conversationId)).toBeNull();
  });

  it('a new thread and the shop’s first answer go on the business’s record, for its staff to read', async () => {
    const asker = await createUser('msgaudit');
    const { data: id } = await start(asker.client, shop, 'Do you do paintless dent repair?');
    const conversationId = id!;
    const entries = async (as: Client) =>
      (
        await as
          .from('dealership_audit_log')
          .select('action, entity_type')
          .eq('entity_id', conversationId)
          .order('id')
      ).data ?? [];

    expect(await entries(staff.client)).toEqual([
      { action: 'inquiry.received', entity_type: 'inquiry' },
    ]);
    await post(staff.client, conversationId, 'We do.');
    await post(staff.client, conversationId, 'Most dents under a foot.');
    // Answered once: the second reply adds nothing.
    expect(await entries(staff.client)).toEqual([
      { action: 'inquiry.received', entity_type: 'inquiry' },
      { action: 'inquiry.answered', entity_type: 'inquiry' },
    ]);
    // The record is the business's: not the member's, another shop's or a dealership's.
    for (const stranger of [asker, otherMember, rivalOwner, dealerStaff])
      expect(await entries(stranger.client), stranger.email).toEqual([]);
  });
});
