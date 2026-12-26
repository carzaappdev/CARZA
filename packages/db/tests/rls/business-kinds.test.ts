import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createPartsShop,
  createServiceShop,
  createUnconfirmedUser,
  createUser,
  review,
  reviewShop,
  setPartsShop,
  setServiceShop,
  type TestUser,
} from './helpers';

// One business, several kinds (the owner, 2026-12-10): a business that already exists adds a service
// shop or a parts shop under the same login and team. Only its owner can; the new shop waits for Carza
// like any other; Carza decides about each kind by itself; and the business's own details are never
// rewritten by the shop that was added. A shop is added only to a business Carza has already approved
// for something.

type Client = TestUser['client'];

let carza: TestUser;
let outsider: TestUser;
/** `detailer`: an approved service shop that sells no cars, with an owner, an admin and staff. */
let owner: TestUser;
let shopAdmin: TestUser;
let staff: TestUser;
let detailer: string;
/** `store`: an approved parts shop that sells no cars. */
let storeOwner: TestUser;
let store: { id: string; website: string };
/** `dealer`: an approved dealership. */
let dealerOwner: TestUser;
let dealer: string;

const website = () => `https://kinds-${randomUUID().slice(0, 6)}.example`;

const addParts = (as: Client, dealershipId: string, extra: Record<string, unknown> = {}) =>
  as.rpc('add_parts_shop', {
    p_dealership_id: dealershipId,
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_categories: ['brakes'],
    ...extra,
  });

const addService = (as: Client, dealershipId: string, extra: Record<string, unknown> = {}) =>
  as.rpc('add_service_shop', {
    p_dealership_id: dealershipId,
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_categories: ['auto-body'],
    ...extra,
  });

/** The business and its shops as the database holds them (read past RLS, to check what was written). */
async function business(id: string) {
  const { data, error } = await admin
    .from('dealerships')
    .select(
      `id, slug, name, phone, email, website, address_line1, postal_code, verification_status,
      service:service_shops ( name, status, paused, slug, postal_code, timezone, categories,
        description, phone, address_line1 ),
      parts:parts_shops ( name, status, paused, slug, postal_code, website, categories, description,
        phone ),
      applications:shop_applications ( kind, legal_name, registration_state, registration_number,
        representative_name, representative_title, applicant_note )`,
    )
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

beforeAll(async () => {
  [carza, outsider, owner, shopAdmin, staff, storeOwner, dealerOwner] = await Promise.all([
    createCarzaAdmin('kindscarza'),
    createUser('kindsoutsider'),
    createUser('kindsowner'),
    createUser('kindsadmin'),
    createUser('kindsstaff'),
    createUser('kindsstore'),
    createUser('kindsdealer'),
  ]);
  detailer = await createServiceShop(owner, { application: { p_website: website() } });
  await addMember(detailer, shopAdmin, 'admin');
  await addMember(detailer, staff, 'staff');
  store = await createPartsShop(storeOwner);
  dealer = await createDealership(dealerOwner);
});

afterAll(cleanup);

describe('a business adds a shop', () => {
  it('its owner adds a parts shop: it waits for Carza under the same business, and nothing else changes', async () => {
    const before = await business(detailer);
    expect((await addParts(owner.client, detailer, { p_name: 'Test Supplies' })).error).toBeNull();

    const after = await business(detailer);
    // The same business: one row, its own details as they were, its service shop still approved.
    expect({ ...after, parts: null, applications: [] }).toEqual({
      ...before,
      parts: null,
      applications: [],
    });
    // Its parts shop: under the business's slug and ZIP code, with the name it gave, waiting.
    expect(after.parts).toMatchObject({
      name: 'Test Supplies',
      status: 'pending',
      paused: false,
      slug: before.slug,
      postal_code: before.postal_code,
    });
    // The application is the business's: its legal name and state, as Carza already knows them.
    const service = after.applications.find((a) => a.kind === 'service');
    const parts = after.applications.find((a) => a.kind === 'parts');
    expect(parts).toMatchObject({
      legal_name: service?.legal_name,
      registration_state: service?.registration_state,
      representative_name: 'Test Owner',
    });

    // Nothing of it is public, and it opens no tools: the team cannot price a part yet.
    const visitor = await anon().from('parts_shops').select('name').eq('dealership_id', detailer);
    expect(visitor.data).toEqual([]);
    const { data: part } = await admin
      .from('parts')
      .select('id')
      .is('carza_price_cents', null)
      .order('id')
      .limit(1)
      .single();
    const priced = await owner.client.from('part_offers').insert({
      dealership_id: detailer,
      part_id: part!.id,
      price_cents: 1000,
      url: `${after.website}/x`,
    });
    expect(priced.error?.code).toBe('42501');
  });

  it('only the owner can: not its admin, its staff, a stranger or a visitor', async () => {
    for (const [who, client] of [
      ['admin', shopAdmin.client],
      ['staff', staff.client],
      ['stranger', outsider.client],
      ['visitor', anon()],
    ] as const) {
      // The parts shop store has none of: a service shop.
      expect((await addService(client, store.id)).error?.code, who).toBe('42501');
    }
    // Not for a business that isn't theirs, and the answer is the same for one that doesn't exist.
    expect((await addService(owner.client, store.id)).error?.code).toBe('42501');
    expect((await addService(owner.client, randomUUID())).error?.code).toBe('42501');
    expect((await business(store.id)).service).toBeNull();
  });

  it('needs a confirmed email address, like every application', async () => {
    const unconfirmed = await createUnconfirmedUser('kindsunconfirmed');
    await addMember(store.id, unconfirmed, 'owner');
    expect((await addService(unconfirmed.client, store.id)).error?.code).toBe('42501');
    expect((await business(store.id)).service).toBeNull();
  });

  it('a business has one shop of each kind, and its owner one open application of a kind', async () => {
    // Already has a parts shop (the first test added it).
    expect((await addParts(owner.client, detailer)).error?.code).toBe('P0001');
    // The store's owner has an open service application once this goes in...
    expect((await addService(storeOwner.client, store.id)).error).toBeNull();
    // ...so cannot open another one for a second business they own. (Made an owner of the dealership
    // here, as the database owner: applying for a business of their own would use up the day's
    // applications, which is another rule.)
    await addMember(dealer, storeOwner, 'owner');
    const refused = await addService(storeOwner.client, dealer);
    expect(refused.error?.code).toBe('P0001');
    expect((await business(dealer)).service).toBeNull();
    await admin
      .from('dealership_members')
      .delete()
      .eq('dealership_id', dealer)
      .eq('user_id', storeOwner.id);
  });

  it('only to a business Carza has approved for something', async () => {
    const boss = await createUser('kindswaiting');
    const waiting = await createServiceShop(boss, {
      status: 'pending',
      application: { p_website: website() },
    });
    // Still waiting for Carza itself, then declined, then suspended: none of them is approved.
    for (const status of ['pending', 'needs_info', 'rejected', 'suspended'] as const) {
      await setServiceShop(waiting, status);
      const refused = await addParts(boss.client, waiting);
      expect(refused.error?.code, status).toBe('P0001');
      expect(refused.error?.message, status).toMatch(/approved/i);
    }
    expect((await business(waiting)).parts).toBeNull();

    // Once Carza approves it, its owner can.
    await setServiceShop(waiting, 'verified');
    expect((await addParts(boss.client, waiting)).error).toBeNull();
    expect((await business(waiting)).parts?.status).toBe('pending');
  });

  it('needs at least one service or kind of part', async () => {
    const boss = await createUser('kindsempty');
    const bare = await createPartsShop(boss);
    expect((await addService(boss.client, bare.id, { p_categories: [] })).error?.code).toBe(
      '22023',
    );
    expect((await business(bare.id)).service).toBeNull();
  });

  it('a parts shop needs the business to have a website: every price links to it', async () => {
    const boss = await createUser('kindsnosite');
    // A service shop that gave no website when it applied.
    const bare = await createServiceShop(boss);
    expect((await business(bare)).website).toBeNull();
    const refused = await addParts(boss.client, bare);
    expect(refused.error?.code).toBe('22023');
    expect(refused.error?.message).toMatch(/website/i);
    expect((await business(bare)).parts).toBeNull();
  });

  it('a dealership adds a service shop and a parts shop; its own row is the dealership’s still', async () => {
    const { error: siteError } = await dealerOwner.client
      .from('dealerships')
      .update({ website: website() })
      .eq('id', dealer);
    expect(siteError).toBeNull();
    const before = await business(dealer);

    expect(
      (await addService(dealerOwner.client, dealer, { p_name: 'Test Service Department' })).error,
    ).toBeNull();
    expect(
      (await addParts(dealerOwner.client, dealer, { p_name: 'Test Parts Counter' })).error,
    ).toBeNull();

    const after = await business(dealer);
    expect(after.verification_status).toBe('verified');
    expect({ name: after.name, phone: after.phone, website: after.website }).toEqual({
      name: before.name,
      phone: before.phone,
      website: before.website,
    });
    expect(after.service).toMatchObject({ name: 'Test Service Department', status: 'pending' });
    expect(after.parts).toMatchObject({ name: 'Test Parts Counter', status: 'pending' });
  });
});

describe('Carza decides about each kind by itself', () => {
  it('approving the parts shop a service business added opens Parts Tools and leaves the service shop as it was', async () => {
    const approved = await reviewShop(carza, detailer, 'approve', { p_kind: 'parts' });
    expect(approved.error).toBeNull();
    const after = await business(detailer);
    expect(after.parts?.status).toBe('verified');
    expect(after.service?.status).toBe('verified');

    // The team can price a part now, on the business's website.
    const { data: part } = await admin
      .from('parts')
      .select('id')
      .is('carza_price_cents', null)
      .order('id')
      .limit(1)
      .single();
    const priced = await staff.client
      .from('part_offers')
      .insert({
        dealership_id: detailer,
        part_id: part!.id,
        price_cents: 1000,
        url: `${after.website}/x`,
      })
      .select('id');
    expect(priced.error).toBeNull();
  });

  it('suspending one kind leaves the other open', async () => {
    const suspended = await reviewShop(carza, detailer, 'suspend', {
      p_kind: 'parts',
      p_message: 'Test: parts only.',
    });
    expect(suspended.error).toBeNull();
    const after = await business(detailer);
    expect(after.parts?.status).toBe('suspended');
    expect(after.service?.status).toBe('verified');
    // The service listing is still the public's to read; the parts page is not.
    const listing = await anon().from('service_shops').select('name').eq('dealership_id', detailer);
    expect(listing.data).toHaveLength(1);
    const page = await anon().from('parts_shops').select('name').eq('dealership_id', detailer);
    expect(page.data).toEqual([]);
  });
});

describe('correcting the application of a shop that was added', () => {
  const correctService = (as: Client, id: string, extra: Record<string, unknown> = {}) =>
    as.rpc('update_added_service_shop', {
      p_dealership_id: id,
      p_representative_name: 'Test Manager',
      p_representative_title: 'Service Manager',
      p_categories: ['tires-wheels'],
      ...extra,
    });
  const correctParts = (as: Client, id: string, extra: Record<string, unknown> = {}) =>
    as.rpc('update_added_parts_shop', {
      p_dealership_id: id,
      p_representative_name: 'Test Manager',
      p_representative_title: 'Parts Manager',
      p_categories: ['care'],
      ...extra,
    });
  /** The business's own row, and what Carza knows it by on the application. */
  const own = (b: Awaited<ReturnType<typeof business>>, kind: 'service' | 'parts') => ({
    name: b.name,
    phone: b.phone,
    email: b.email,
    website: b.website,
    address_line1: b.address_line1,
    postal_code: b.postal_code,
    legal_name: b.applications.find((a) => a.kind === kind)?.legal_name,
    registration_state: b.applications.find((a) => a.kind === kind)?.registration_state,
  });

  it('its owner corrects it and sends it back: the shop and who applied change, the business does not', async () => {
    // The store's added service shop is still waiting (see "one shop of each kind"). Carza asks for more.
    await setServiceShop(store.id, 'needs_info');
    const before = await business(store.id);
    const { error } = await correctService(storeOwner.client, store.id, {
      p_name: 'Test Install Bay',
      p_description: 'Wheels and tires fitted.',
      p_shop_phone: '(212) 555-0144',
      p_shop_postal_code: '10001',
      p_shop_address_line1: '5 Service Rd',
      p_registration_number: 'ab-123',
      p_note: 'Added our license number.',
    });
    expect(error).toBeNull();

    const after = await business(store.id);
    // Back in Carza's queue, with what was sent.
    expect(after.service).toMatchObject({
      name: 'Test Install Bay',
      status: 'pending',
      categories: ['tires-wheels'],
      description: 'Wheels and tires fitted.',
      phone: '(212) 555-0144',
      address_line1: '5 Service Rd',
      postal_code: '10001',
    });
    expect(after.applications.find((a) => a.kind === 'service')).toMatchObject({
      representative_name: 'Test Manager',
      representative_title: 'Service Manager',
      registration_number: 'AB-123',
      applicant_note: 'Added our license number.',
    });
    // The business is what it was, and so is what Carza knows it by; its parts shop too.
    expect(own(after, 'service')).toEqual(own(before, 'service'));
    expect(after.parts).toEqual(before.parts);
    // And the business's record says it went back to Carza.
    const { data: log } = await admin
      .from('dealership_audit_log')
      .select('action, detail, data')
      .eq('dealership_id', store.id)
      .order('id', { ascending: false })
      .limit(1)
      .single();
    expect(log).toEqual({
      action: 'application.resubmitted',
      detail: 'Added our license number.',
      data: { kind: 'service', added: true },
    });
  });

  it('a name or ZIP code left blank is the business’s own', async () => {
    const before = await business(store.id);
    expect((await correctService(storeOwner.client, store.id, { p_name: '  ' })).error).toBeNull();
    const after = await business(store.id);
    expect(after.service).toMatchObject({
      name: before.name,
      postal_code: before.postal_code.slice(0, 5),
      phone: null,
      address_line1: null,
    });
  });

  it('only its owner can: not its admin, a stranger or a visitor', async () => {
    await addMember(store.id, shopAdmin, 'admin');
    const before = await business(store.id);
    for (const [who, client] of [
      ['admin', shopAdmin.client],
      ['stranger', outsider.client],
      ['visitor', anon()],
    ] as const)
      expect(
        (await correctService(client, store.id, { p_name: 'Not Mine' })).error?.code,
        who,
      ).toBe('42501');
    // The same answer for a business that doesn't exist.
    expect((await correctService(storeOwner.client, randomUUID())).error?.code).toBe('42501');
    expect(await business(store.id)).toEqual(before);
  });

  it('only while Carza hasn’t decided', async () => {
    for (const status of ['verified', 'rejected', 'suspended'] as const) {
      await setServiceShop(store.id, status);
      expect((await correctService(storeOwner.client, store.id)).error?.code, status).toBe('42501');
      expect((await business(store.id)).service?.status, status).toBe(status);
    }
    await setServiceShop(store.id, 'pending');
  });

  it('needs at least one service', async () => {
    const refused = await correctService(storeOwner.client, store.id, { p_categories: [] });
    expect(refused.error?.code).toBe('22023');
  });

  it('is not for a shop that is all its business is: that application is corrected whole', async () => {
    const boss = await createUser('kindswhole');
    const whole = await createServiceShop(boss, { status: 'pending' });
    const before = await business(whole);
    expect((await correctService(boss.client, whole, { p_name: 'Half A Name' })).error?.code).toBe(
      '42501',
    );
    expect(await business(whole)).toEqual(before);
  });

  it('a parts shop that was added: the same, and the business must still have its website', async () => {
    const boss = await createUser('kindspartsfix');
    const shop = await createServiceShop(boss, { application: { p_website: website() } });
    await addMember(shop, shopAdmin, 'admin');
    expect((await addParts(boss.client, shop)).error).toBeNull();
    await setPartsShop(shop, 'needs_info');
    const before = await business(shop);

    // Not its admin's, and not once Carza has decided.
    expect((await correctParts(shopAdmin.client, shop)).error?.code).toBe('42501');

    const { error } = await correctParts(boss.client, shop, {
      p_name: 'Test Parts Desk',
      p_description: 'Care products shipped anywhere.',
      p_shop_phone: '(212) 555-0155',
      p_note: 'Changed what we sell.',
    });
    expect(error).toBeNull();
    const after = await business(shop);
    expect(after.parts).toMatchObject({
      name: 'Test Parts Desk',
      status: 'pending',
      categories: ['care'],
      description: 'Care products shipped anywhere.',
      phone: '(212) 555-0155',
      postal_code: before.postal_code.slice(0, 5),
    });
    expect(after.applications.find((a) => a.kind === 'parts')).toMatchObject({
      representative_title: 'Parts Manager',
      applicant_note: 'Changed what we sell.',
    });
    expect(own(after, 'parts')).toEqual(own(before, 'parts'));
    expect(after.service).toEqual(before.service);

    expect((await correctParts(boss.client, shop, { p_categories: [] })).error?.code).toBe('22023');

    // The business takes its website down (its settings): the correction says to put it back first.
    const cleared = await boss.client.from('dealerships').update({ website: null }).eq('id', shop);
    expect(cleared.error).toBeNull();
    const refused = await correctParts(boss.client, shop);
    expect(refused.error?.code).toBe('22023');
    expect(refused.error?.message).toMatch(/website/i);

    for (const status of ['verified', 'rejected', 'suspended'] as const) {
      await setPartsShop(shop, status);
      expect((await correctParts(boss.client, shop)).error?.code, status).toBe('42501');
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Probing the gaps: each test below makes its own businesses and people, so none depends on another.
// ---------------------------------------------------------------------------------------------------

type Host = 'service' | 'parts' | 'dealer';
/** The kinds Carza can still decide about while a business is approved for something else. */
const CLOSED = ['pending', 'needs_info', 'rejected', 'suspended'] as const;

/**
 * An approved business of the given kind, with a website, an owner, an admin and staff. The kind it is
 * approved for is approved the way Carza approves it (the review), so its website counts as reviewed.
 */
async function approvedBusiness(host: Host) {
  const [boss, deputy, hand] = await Promise.all([
    createUser(`kinds${host}boss`),
    createUser(`kinds${host}deputy`),
    createUser(`kinds${host}hand`),
  ]);
  let id: string;
  if (host === 'service') {
    id = await createServiceShop(boss, {
      status: 'pending',
      application: { p_website: website() },
    });
    expect((await reviewShop(carza, id, 'approve')).error).toBeNull();
  } else if (host === 'parts') {
    id = (await createPartsShop(boss, { status: 'pending' })).id;
    expect((await reviewShop(carza, id, 'approve', { p_kind: 'parts' })).error).toBeNull();
  } else {
    id = await createDealership(boss);
    const site = await boss.client.from('dealerships').update({ website: website() }).eq('id', id);
    expect(site.error).toBeNull();
  }
  await Promise.all([addMember(id, deputy, 'admin'), addMember(id, hand, 'staff')]);
  return { id, boss, deputy, hand, team: [boss, deputy, hand] as const };
}

/** A catalog part nobody has priced, so what the public summary says about it is ours alone. */
async function unpricedPart() {
  const [{ data: parts }, { data: offers }] = await Promise.all([
    admin.from('parts').select('id').is('carza_price_cents', null).order('id'),
    admin.from('part_offers').select('part_id'),
  ]);
  const priced = new Set((offers ?? []).map((o) => o.part_id));
  const part = (parts ?? []).find((p) => !priced.has(p.id));
  if (!part) throw new Error('Every catalog part has a price already.');
  return part.id;
}

const websiteOf = async (id: string) => (await business(id)).website ?? '';
const partsRow = async (id: string) =>
  (await admin.from('parts_shops').select('*').eq('dealership_id', id).single()).data;
const serviceRow = async (id: string) =>
  (await admin.from('service_shops').select('*').eq('dealership_id', id).single()).data;

/** What the world reads of a business's shops: its pages, its prices, and the search. */
async function publicView(as: Client, id: string, part: number) {
  const [service, parts, offers, summary] = await Promise.all([
    as.from('service_shops').select('dealership_id').eq('dealership_id', id),
    as.from('parts_shops').select('dealership_id').eq('dealership_id', id),
    as.from('part_offers').select('id').eq('dealership_id', id),
    as.rpc('part_offer_summary'),
  ]);
  return {
    service: service.data?.length ?? 0,
    parts: parts.data?.length ?? 0,
    offers: offers.data?.length ?? 0,
    summary: (summary.data ?? []).filter((r) => r.part_id === part).length,
  };
}

/** Whether the search for this business's added service shop (towing, around ZIP 10001) finds it. */
async function searchFinds(as: Client, id: string) {
  const { data, error } = await as.rpc('search_service_shops', {
    p_category: 'towing',
    p_lat: 40.7506,
    p_lng: -73.9972,
    p_radius_miles: 25,
    p_limit: 48,
  });
  expect(error).toBeNull();
  return (data ?? []).some((r) => r.dealership_id === id);
}

describe('a parts shop that was added opens nothing until Carza approves parts', () => {
  for (const host of ['service', 'dealer'] as const) {
    it(`added to an approved ${host} business: waiting, sent back, declined or suspended, its team prices nothing and edits nothing of its page, and the public sees none of it`, async () => {
      const b = await approvedBusiness(host);
      expect((await addParts(b.boss.client, b.id)).error).toBeNull();
      const site = await websiteOf(b.id);
      const part = await unpricedPart();
      const { data: spare } = await admin
        .from('parts')
        .select('id')
        .is('carza_price_cents', null)
        .neq('id', part)
        .order('id')
        .limit(1)
        .single();

      // A price set while Carza approved of it, so there is one to change, remove and hide.
      await setPartsShop(b.id, 'verified');
      const made = await b.hand.client
        .from('part_offers')
        .insert({ dealership_id: b.id, part_id: part, price_cents: 4_321, url: `${site}/p` })
        .select('id')
        .single();
      expect(made.error).toBeNull();
      expect((await publicView(anon(), b.id, part)).summary).toBe(1);

      for (const status of CLOSED) {
        await setPartsShop(b.id, status);
        const pageBefore = await partsRow(b.id);
        for (const member of b.team) {
          const who = `${status}, ${member.email}`;
          const added = await member.client.from('part_offers').insert({
            dealership_id: b.id,
            part_id: spare!.id,
            price_cents: 1_000,
            url: `${site}/q`,
          });
          expect(added.error?.code, who).toBe('42501');
          const changed = await member.client
            .from('part_offers')
            .update({ price_cents: 1 })
            .eq('id', made.data!.id)
            .select('id');
          expect(changed.data ?? [], who).toEqual([]);
          const removed = await member.client
            .from('part_offers')
            .delete()
            .eq('id', made.data!.id)
            .select('id');
          expect(removed.data ?? [], who).toEqual([]);
          for (const values of [
            { description: 'Opened early.' },
            { categories: ['engine' as const] },
            { phone: '(212) 555-0177' },
            { postal_code: '78701' },
            { paused: true },
          ]) {
            const edited = await member.client
              .from('parts_shops')
              .update(values)
              .eq('dealership_id', b.id)
              .select('dealership_id');
            expect(edited.data ?? [], `${who} ${JSON.stringify(values)}`).toEqual([]);
          }
        }
        // Its name and standing are never the team's to write.
        for (const [column, value] of Object.entries({ name: 'Renamed', status: 'verified' })) {
          const attempt = await b.boss.client
            .from('parts_shops')
            .update({ [column]: value } as never)
            .eq('dealership_id', b.id);
          expect(attempt.error?.code, `${status} ${column}`).toBe('42501');
        }
        expect(await partsRow(b.id), status).toEqual(pageBefore);
        const { data: kept } = await admin
          .from('part_offers')
          .select('price_cents')
          .eq('dealership_id', b.id);
        expect(kept, status).toEqual([{ price_cents: 4_321 }]);

        // The public, a stranger, and the team itself in the summary: none of it.
        for (const [who, as] of [
          ['visitor', anon()],
          ['stranger', outsider.client],
        ] as const)
          expect(await publicView(as, b.id, part), `${status} ${who}`).toMatchObject({
            parts: 0,
            offers: 0,
            summary: 0,
          });
        expect((await publicView(b.boss.client, b.id, part)).summary, status).toBe(0);
      }

      // All along the business was approved for what it was, so its team passed the business-wide
      // checks: its service listing is the public's still, or it is still an approved dealership.
      if (host === 'service') expect((await publicView(anon(), b.id, part)).service).toBe(1);
      else expect((await business(b.id)).verification_status).toBe('verified');
    });
  }
});

describe('a service shop that was added opens nothing until Carza approves service', () => {
  for (const host of ['parts', 'dealer'] as const) {
    it(`added to an approved ${host} business: waiting, sent back, declined or suspended, it is in no search, takes no message, and its team edits nothing of its listing`, async () => {
      const b = await approvedBusiness(host);
      expect(
        (
          await addService(b.boss.client, b.id, {
            p_categories: ['towing'],
            p_shop_postal_code: '10001',
          })
        ).error,
      ).toBeNull();
      const visitor = await createUser('kindsvisitor');

      // Listed, the search finds it: so not finding it below means something.
      await setServiceShop(b.id, 'verified');
      expect(await searchFinds(anon(), b.id)).toBe(true);

      for (const status of CLOSED) {
        await setServiceShop(b.id, status);
        const listingBefore = await serviceRow(b.id);
        for (const member of b.team) {
          const who = `${status}, ${member.email}`;
          for (const values of [
            { description: 'Opened early.' },
            { categories: ['mechanics' as const] },
            { phone: '(212) 555-0177' },
            { address_line1: '1 Early St' },
            { opening_hours: null },
            { postal_code: '78701' },
            { paused: true },
          ]) {
            const edited = await member.client
              .from('service_shops')
              .update(values)
              .eq('dealership_id', b.id)
              .select('dealership_id');
            expect(edited.data ?? [], `${who} ${JSON.stringify(values)}`).toEqual([]);
          }
        }
        for (const [column, value] of Object.entries({ name: 'Renamed', status: 'verified' })) {
          const attempt = await b.boss.client
            .from('service_shops')
            .update({ [column]: value } as never)
            .eq('dealership_id', b.id);
          expect(attempt.error?.code, `${status} ${column}`).toBe('42501');
        }
        expect(await serviceRow(b.id), status).toEqual(listingBefore);

        // Not on its page, not in the search (for anyone, its own team included), and no thread.
        for (const [who, as] of [
          ['visitor', anon()],
          ['stranger', outsider.client],
        ] as const) {
          const page = await as.from('service_shops').select('name').eq('dealership_id', b.id);
          expect(page.data, `${status} ${who}`).toEqual([]);
        }
        for (const as of [anon(), outsider.client, b.boss.client])
          expect(await searchFinds(as, b.id), status).toBe(false);
        const asked = await visitor.client.rpc('start_service_conversation', {
          p_dealership_id: b.id,
          p_body: 'Can you tow today?',
        });
        expect(asked.error?.code, status).toBe('P0002');
      }
      const { count } = await admin
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('service_shop_id', b.id);
      expect(count).toBe(0);
      if (host === 'parts') {
        const page = await anon().from('parts_shops').select('name').eq('dealership_id', b.id);
        expect(page.data).toHaveLength(1);
      }
    });
  }

  it('its threads close when Carza suspends service, though the business stays approved for parts', async () => {
    const b = await approvedBusiness('parts');
    expect((await addService(b.boss.client, b.id)).error).toBeNull();
    expect((await reviewShop(carza, b.id, 'approve')).error).toBeNull();
    const member = await createUser('kindsmember');
    const { data: thread, error } = await member.client.rpc('start_service_conversation', {
      p_dealership_id: b.id,
      p_body: 'Do you do alignments?',
    });
    expect(error).toBeNull();
    const read = async (as: Client) =>
      (await as.from('messages').select('id').eq('conversation_id', thread!)).data?.length ?? 0;
    expect(await read(b.hand.client)).toBe(1);

    expect(
      (await reviewShop(carza, b.id, 'suspend', { p_message: 'Test: service only.' })).error,
    ).toBeNull();
    for (const who of b.team) {
      expect(await read(who.client), who.email).toBe(0);
      const answered = await who.client
        .from('messages')
        .insert({ conversation_id: thread!, body: 'Yes, come by.' });
      expect(answered.error, who.email).not.toBeNull();
      const seen = await who.client.from('conversations').select('id').eq('id', thread!);
      expect(seen.data, who.email).toEqual([]);
    }
    const more = await member.client
      .from('messages')
      .insert({ conversation_id: thread!, body: 'Hello?' });
    expect(more.error?.code).toBe('P0001');
    // The parts page is untouched by it.
    const page = await anon().from('parts_shops').select('name').eq('dealership_id', b.id);
    expect(page.data).toHaveLength(1);
  });
});

describe('Carza decides each kind by itself (every step)', () => {
  it('every decision on the added kind leaves the other kind’s standing, pause and public page as they were, and the other way round', async () => {
    const b = await approvedBusiness('service');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    const part = await unpricedPart();

    // The service listing paused by its owner: a decision on parts must not put it back on.
    const paused = await b.boss.client
      .from('service_shops')
      .update({ paused: true })
      .eq('dealership_id', b.id)
      .select('paused');
    expect(paused.data).toEqual([{ paused: true }]);
    const service = await serviceRow(b.id);
    const steps = [
      ['request_info', 'needs_info'],
      ['decline', 'rejected'],
      ['reopen', 'pending'],
      ['approve', 'verified'],
      ['suspend', 'suspended'],
      ['reinstate', 'verified'],
    ] as const;
    for (const [action, to] of steps) {
      const decided = await reviewShop(carza, b.id, action, {
        p_kind: 'parts',
        p_message: 'Test: parts only.',
      });
      expect(decided.error, action).toBeNull();
      expect(decided.data, action).toBe(to);
      const now = await serviceRow(b.id);
      expect({ ...now, updated_at: null }, action).toEqual({ ...service, updated_at: null });
      expect((await publicView(anon(), b.id, part)).service, action).toBe(0);
    }

    // And the other way round: the service listing back on, then decided about; parts stays as it is.
    await b.boss.client.from('service_shops').update({ paused: false }).eq('dealership_id', b.id);
    const parts = await partsRow(b.id);
    for (const [action, to] of [
      ['suspend', 'suspended'],
      ['reinstate', 'verified'],
    ] as const) {
      const decided = await reviewShop(carza, b.id, action, { p_message: 'Test: service only.' });
      expect(decided.data, action).toBe(to);
      expect({ ...(await partsRow(b.id)), updated_at: null }, action).toEqual({
        ...parts,
        updated_at: null,
      });
      expect((await publicView(anon(), b.id, part)).parts, action).toBe(1);
    }
  });

  it('a Carza admin on the business’s own team decides neither kind', async () => {
    const b = await approvedBusiness('service');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    const insider = await createCarzaAdmin('kindsinsider');
    await addMember(b.id, insider, 'staff');
    const before = await business(b.id);
    for (const [kind, action] of [
      ['parts', 'approve'],
      ['parts', 'decline'],
      ['service', 'suspend'],
    ] as const) {
      const attempt = await reviewShop(insider, b.id, action, {
        p_kind: kind,
        p_message: 'Test: my own.',
      });
      expect(attempt.error?.code, `${kind} ${action}`).toBe('42501');
    }
    const after = await business(b.id);
    expect(after.parts?.status).toBe('pending');
    expect(after.service?.status).toBe('verified');
    expect(after).toEqual(before);
  });
});

describe('one open application of a kind, whichever way it was made', () => {
  it('an added shop still waiting is the owner’s open application: no new business of that kind meanwhile', async () => {
    const parts = await approvedBusiness('service');
    expect((await addParts(parts.boss.client, parts.id)).error).toBeNull();
    const refusedParts = await parts.boss.client.rpc('submit_parts_application', {
      p_name: 'Second Parts Co',
      p_legal_name: 'Second Parts Co LLC',
      p_registration_state: 'NY',
      p_representative_name: 'Test Owner',
      p_representative_title: 'Owner',
      p_address_line1: '1 Main St',
      p_postal_code: '10001',
      p_timezone: 'America/New_York',
      p_phone: '(212) 555-0100',
      p_email: `second-${randomUUID().slice(0, 6)}@rls.test`,
      p_website: website(),
      p_categories: ['brakes'],
    });
    expect(refusedParts.error?.code).toBe('P0001');

    const service = await approvedBusiness('parts');
    expect((await addService(service.boss.client, service.id)).error).toBeNull();
    const refusedService = await service.boss.client.rpc('submit_service_application', {
      p_name: 'Second Body Shop',
      p_legal_name: 'Second Body Shop LLC',
      p_registration_state: 'NY',
      p_representative_name: 'Test Owner',
      p_representative_title: 'Owner',
      p_address_line1: '1 Main St',
      p_postal_code: '10001',
      p_timezone: 'America/New_York',
      p_phone: '(212) 555-0100',
      p_email: `second-${randomUUID().slice(0, 6)}@rls.test`,
      p_categories: ['auto-body'],
    });
    expect(refusedService.error?.code).toBe('P0001');

    for (const boss of [parts.boss, service.boss]) {
      const { count } = await admin
        .from('dealership_members')
        .select('dealership_id', { count: 'exact', head: true })
        .eq('user_id', boss.id);
      expect(count).toBe(1);
    }
  });

  it('adding a shop counts against the day’s three applications', async () => {
    const boss = await createUser('kindsbusy');
    const owned = await Promise.all(
      [1, 2, 3, 4].map(async (n) => {
        const id = await createDealership(await createUser(`kindsbusy${n}`));
        await addMember(id, boss, 'owner');
        return id;
      }),
    );
    for (const id of owned.slice(0, 3)) {
      expect((await addService(boss.client, id)).error).toBeNull();
      // Carza decides, so the next one is not refused for being a second open application.
      await setServiceShop(id, 'verified');
    }
    const fourth = await addService(boss.client, owned[3]!);
    expect(fourth.error?.code).toBe('CZ429');
    expect((await business(owned[3]!)).service).toBeNull();
  });
});

describe('the whole-application corrections are not for a shop that was added', () => {
  // They take a business's name, address, contacts, website, legal name and state, and rewrite the
  // business from them: right for a shop that is all its business is, and for no other. Called
  // directly (the app never does, for an added shop), they refuse, and nothing is written.
  const elsewhere = {
    p_name: 'Renamed Shop',
    p_legal_name: 'Somebody Else LLC',
    p_registration_state: 'CA',
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_address_line1: '99 Elsewhere Ave',
    p_postal_code: '10001',
    p_timezone: 'America/New_York',
    p_phone: '(212) 555-0199',
    p_email: 'elsewhere@rls.test',
    p_website: 'https://elsewhere.example',
  };

  it('a service shop added to a parts business: refused, and the business, its parts shop and what Carza knows it by are as they were', async () => {
    const b = await approvedBusiness('parts');
    expect((await addService(b.boss.client, b.id)).error).toBeNull();
    const before = await business(b.id);
    const { error } = await b.boss.client.rpc('update_service_application', {
      ...elsewhere,
      p_dealership_id: b.id,
      p_categories: ['auto-body'],
    });
    expect(error?.code).toBe('42501');
    expect(await business(b.id)).toEqual(before);
  });

  it('a parts shop added to a dealership: the same', async () => {
    const b = await approvedBusiness('dealer');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    const before = await business(b.id);
    const { error } = await b.boss.client.rpc('update_parts_application', {
      ...elsewhere,
      p_dealership_id: b.id,
      p_categories: ['care'],
    });
    expect(error?.code).toBe('42501');
    expect(await business(b.id)).toEqual(before);
  });

  it('nor for the first shop of a business, once the business has added the other kind', async () => {
    // A service shop that is all its business is, still waiting; its owner cannot add to it yet
    // (nothing is approved), so the second kind is given by the database owner here.
    const boss = await createUser('kindsfirst');
    const first = await createServiceShop(boss, {
      status: 'pending',
      application: { p_website: website() },
    });
    const whole = {
      ...elsewhere,
      p_dealership_id: first,
      p_categories: ['auto-body' as const],
    };
    // While it is all the business is, the whole application is how it is corrected.
    expect((await boss.client.rpc('update_service_application', whole)).error).toBeNull();
    expect((await business(first)).name).toBe('Renamed Shop');

    await setServiceShop(first, 'verified');
    expect((await addParts(boss.client, first)).error).toBeNull();
    await setServiceShop(first, 'needs_info');
    const before = await business(first);
    const refused = await boss.client.rpc('update_service_application', {
      ...whole,
      p_name: 'Renamed Again',
    });
    expect(refused.error?.code).toBe('42501');
    expect(await business(first)).toEqual(before);
    // Its own correction is the shorter one now.
    const shorter = await boss.client.rpc('update_added_service_shop', {
      p_dealership_id: first,
      p_representative_name: 'Test Owner',
      p_representative_title: 'Owner',
      p_categories: ['auto-body'],
      p_name: 'Renamed Again',
    });
    expect(shorter.error).toBeNull();
    const after = await business(first);
    expect(after.service).toMatchObject({ name: 'Renamed Again', status: 'pending' });
    expect(after.name).toBe(before.name);
  });
});

describe('a parts shop’s prices come back only through a review of the parts shop', () => {
  // Every price links to the business's website, so a business that changes its website loses its
  // public prices until Carza has looked at the new one. That look is the parts shop's own review,
  // where the reviewer is shown the prices. Marking the website reviewed from the review of another
  // kind of the same business (which shows no prices) must not put them back.
  const shown = async (id: string) =>
    ((await anon().from('part_offers').select('id').eq('dealership_id', id)).data ?? []).length;

  /** An approved parts shop of this business with one price members can see, then moved to a new website. */
  async function movedShop(id: string, boss: TestUser) {
    const part = await unpricedPart();
    const site = await websiteOf(id);
    const priced = await boss.client
      .from('part_offers')
      .insert({ dealership_id: id, part_id: part, price_cents: 1000, url: `${site}/a` });
    expect(priced.error).toBeNull();
    expect(await shown(id)).toBe(1);

    // A new website, and the price pointed at it: hidden until Carza has looked.
    const moved = website();
    const site2 = await boss.client.from('dealerships').update({ website: moved }).eq('id', id);
    expect(site2.error).toBeNull();
    const link = await boss.client
      .from('part_offers')
      .update({ url: `${moved}/a` })
      .eq('dealership_id', id);
    expect(link.error).toBeNull();
    expect((await business(id)).parts?.website).toBeNull();
    expect(await shown(id)).toBe(0);
    return moved;
  }

  it('not when Carza approves a service shop the business then adds', async () => {
    const b = await approvedBusiness('parts');
    const moved = await movedShop(b.id, b.boss);

    expect((await addService(b.boss.client, b.id)).error).toBeNull();
    expect((await reviewShop(carza, b.id, 'approve')).error).toBeNull();
    const after = await business(b.id);
    expect(after.service?.status).toBe('verified');
    // The business's website counts as reviewed (its listing may link to it); the parts shop's does not.
    expect(after.parts?.website).toBeNull();
    expect(await shown(b.id)).toBe(0);

    // The parts shop's own review brings them back.
    const looked = await reviewShop(carza, b.id, 'review_website', { p_kind: 'parts' });
    expect(looked.error).toBeNull();
    expect((await business(b.id)).parts?.website).toBe(moved);
    expect(await shown(b.id)).toBe(1);
  });

  it('not when Carza reviews the website from the dealership’s own review', async () => {
    const b = await approvedBusiness('dealer');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    expect((await reviewShop(carza, b.id, 'approve', { p_kind: 'parts' })).error).toBeNull();
    const moved = await movedShop(b.id, b.boss);

    expect((await review(carza, b.id, 'review_website')).error).toBeNull();
    expect((await business(b.id)).parts?.website).toBeNull();
    expect(await shown(b.id)).toBe(0);

    const looked = await reviewShop(carza, b.id, 'review_website', { p_kind: 'parts' });
    expect(looked.error).toBeNull();
    expect((await business(b.id)).parts?.website).toBe(moved);
    expect(await shown(b.id)).toBe(1);
  });

  it('and a parts shop added to a business whose website is already reviewed still waits for its own review', async () => {
    // The service shop's approval covered the website. A parts shop added afterwards starts with none.
    const b = await approvedBusiness('service');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    expect((await business(b.id)).parts).toMatchObject({ status: 'pending', website: null });
    expect((await reviewShop(carza, b.id, 'approve', { p_kind: 'parts' })).error).toBeNull();
    expect((await business(b.id)).parts?.website).toBe(await websiteOf(b.id));
  });
});

describe('an added shop always has an application behind it', () => {
  it('a business Carza holds no application for cannot add one: there would be nothing to review', async () => {
    const boss = await createUser('kindsnopaper');
    const old = await createDealership(boss);
    const gone = await admin.from('dealer_applications').delete().eq('dealership_id', old);
    expect(gone.error).toBeNull();
    const refused = await addService(boss.client, old);
    expect(refused.error?.code).toBe('P0001');
    expect((await business(old)).service).toBeNull();
  });
});

describe('when the last owner of a business with two kinds goes', () => {
  it('both approved kinds are suspended, and neither page nor price stays public', async () => {
    const b = await approvedBusiness('service');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    expect((await reviewShop(carza, b.id, 'approve', { p_kind: 'parts' })).error).toBeNull();
    const part = await unpricedPart();
    const site = await websiteOf(b.id);
    const priced = await b.hand.client
      .from('part_offers')
      .insert({ dealership_id: b.id, part_id: part, price_cents: 2_500, url: `${site}/p` });
    expect(priced.error).toBeNull();
    expect(await publicView(anon(), b.id, part)).toEqual({
      service: 1,
      parts: 1,
      offers: 1,
      summary: 1,
    });

    expect((await admin.auth.admin.deleteUser(b.boss.id)).error).toBeNull();
    const after = await business(b.id);
    expect(after.service?.status).toBe('suspended');
    expect(after.parts?.status).toBe('suspended');
    expect(await publicView(anon(), b.id, part)).toEqual({
      service: 0,
      parts: 0,
      offers: 0,
      summary: 0,
    });
    // Nobody left in charge: the admin can no longer price or edit either.
    const tried = await b.deputy.client
      .from('part_offers')
      .update({ price_cents: 1 })
      .eq('dealership_id', b.id)
      .select('id');
    expect(tried.data ?? []).toEqual([]);
  });

  it('a kind still waiting stays waiting, private, and Carza cannot approve it with no owner', async () => {
    const b = await approvedBusiness('service');
    expect((await addParts(b.boss.client, b.id)).error).toBeNull();
    expect((await admin.auth.admin.deleteUser(b.boss.id)).error).toBeNull();

    const after = await business(b.id);
    expect(after.service?.status).toBe('suspended');
    expect(after.parts?.status).toBe('pending');
    const approved = await reviewShop(carza, b.id, 'approve', { p_kind: 'parts' });
    expect(approved.error?.code).toBe('P0001');
    expect((await business(b.id)).parts?.status).toBe('pending');
    const page = await anon().from('parts_shops').select('name').eq('dealership_id', b.id);
    expect(page.data).toEqual([]);
  });
});

describe('the activity of a business with every kind', () => {
  it('staff see the day-to-day; only its owner and admins see what is about the business itself', async () => {
    const { id, boss, deputy, hand } = await approvedBusiness('dealer');
    expect((await addService(boss.client, id)).error).toBeNull();
    expect((await addParts(boss.client, id)).error).toBeNull();
    await setServiceShop(id, 'verified');
    await setPartsShop(id, 'verified');

    const daily = ['inquiry', 'lead', 'listing', 'offer', 'part_offer', 'sale', 'test_drive'];
    const itself = 'application dealership document invitation member parts_shop service_shop';
    const all = [...daily, ...itself.split(' ')].sort();
    const { error } = await admin.from('dealership_audit_log').insert(
      all.map((entity_type) => ({
        dealership_id: id,
        actor_kind: 'system',
        action: 'test.each_kind',
        entity_type,
        summary: 'One entry of each kind',
      })),
    );
    expect(error).toBeNull();

    const seen = async (reader: TestUser) =>
      (
        await reader.client
          .from('dealership_audit_log')
          .select('entity_type')
          .eq('dealership_id', id)
          .eq('action', 'test.each_kind')
      ).data
        ?.map((entry) => entry.entity_type)
        .sort();
    expect(await seen(hand)).toEqual(daily);
    for (const reader of [boss, deputy, carza]) expect(await seen(reader)).toEqual(all);
    expect(await seen(outsider)).toEqual([]);
  });
});
