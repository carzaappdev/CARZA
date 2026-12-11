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
  reviewShop,
  type TestUser,
} from './helpers';

// One business, several kinds (the owner, 2026-12-10): a business that already exists adds a service
// shop or a parts shop under the same login and team. Only its owner can; the new shop waits for Carza
// like any other; Carza decides about each kind by itself; and the business's own details are never
// rewritten by the shop that was added.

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
      service:service_shops ( name, status, paused, slug, postal_code, timezone ),
      parts:parts_shops ( name, status, paused, slug, postal_code, website ),
      applications:shop_applications ( kind, legal_name, registration_state, representative_name )`,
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
    const { data: part } = await admin.from('parts').select('id').limit(1).single();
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
    const { data: part } = await admin.from('parts').select('id').limit(1).single();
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
  const correction = (id: string, name: string) => ({
    p_dealership_id: id,
    p_name: name,
    p_legal_name: 'Somebody Else LLC',
    p_registration_state: 'NY',
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_address_line1: '99 Elsewhere Ave',
    p_postal_code: '10001',
    p_timezone: 'America/New_York',
    p_phone: '(212) 555-0199',
    p_email: 'elsewhere@rls.test',
  });

  it('a service shop added to a parts business never rewrites that business', async () => {
    // The store's added service shop is still waiting (see "one shop of each kind").
    const before = await business(store.id);
    expect(before.service?.status).toBe('pending');
    const { error } = await storeOwner.client.rpc('update_service_application', {
      ...correction(store.id, 'Test Install Bay'),
      p_categories: ['tires-wheels'],
      p_website: 'https://elsewhere.example',
    });
    expect(error).toBeNull();

    const after = await business(store.id);
    expect(after.service).toMatchObject({ name: 'Test Install Bay', status: 'pending' });
    // The business is what it was: its name, its contact details, and above all its website, which
    // every one of its prices links to.
    for (const field of ['name', 'phone', 'email', 'website', 'address_line1'] as const)
      expect(after[field], field).toBe(before[field]);
    expect(after.parts?.website).toBe(before.parts?.website);
  });

  it('a parts shop added to a service business never rewrites that business', async () => {
    const boss = await createUser('kindscorrect');
    const shop = await createServiceShop(boss, { application: { p_website: website() } });
    expect((await addParts(boss.client, shop)).error).toBeNull();
    const before = await business(shop);
    const { error } = await boss.client.rpc('update_parts_application', {
      ...correction(shop, 'Test Parts Desk'),
      p_categories: ['care'],
      p_website: 'https://elsewhere.example',
    });
    expect(error).toBeNull();

    const after = await business(shop);
    expect(after.parts).toMatchObject({ name: 'Test Parts Desk', status: 'pending' });
    for (const field of ['name', 'phone', 'email', 'website', 'address_line1'] as const)
      expect(after[field], field).toBe(before[field]);
    expect(after.service?.name).toBe(before.service?.name);
  });
});
