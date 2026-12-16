import { randomUUID } from 'node:crypto';
import { isPartLink, isSameSite } from '@carza/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createPartsShop,
  createServiceShop,
  createUnconfirmedUser,
  createUser,
  deleteAfterwards,
  partsApplication,
  reviewShop,
  setPartsShop,
  shopReviewVersion,
  type TestUser,
} from './helpers';

// Parts shops: an approved parts business gets a public shop page and can put its own price, and a link
// to that part on its own website, on parts in the catalog. Members buy on the seller's site; Carza takes
// no payment. Nothing of a shop is public before Carza approves it, and only Carza decides.
//
// Every shop made here sells brakes, from New York, on a website of its own under `.example`. Each test
// prices a part its shop has not priced yet (see `freshPart`), and reads prices shop by shop.

type Client = TestUser['client'];
type Shop = { id: string; website: string };

let carza: TestUser;
let outsider: TestUser;
/** `shop`: approved and listed, with an owner, an admin and a member of staff. */
let owner: TestUser;
let shopAdmin: TestUser;
let staff: TestUser;
let shop: Shop;
/** `rival`: another approved and listed shop. */
let rivalOwner: TestUser;
let rival: Shop;
/** `pending`: has applied and waits for Carza, with a member of staff. */
let pendingOwner: TestUser;
let pendingStaff: TestUser;
let pending: Shop;

/** Every part in the catalog a shop can price: all but what Carza sells itself. */
let catalog: number[] = [];
/** A part nobody had priced when this file started: the summary test's, and no other test's. */
let summaryPart: number;
const handedOut = new Map<string, number>();
/** A catalog part this shop has not been given before in this file. */
const freshPart = (dealershipId: string) => {
  const ours = catalog.filter((id) => id !== summaryPart);
  const n = handedOut.get(dealershipId) ?? 0;
  handedOut.set(dealershipId, n + 1);
  const id = ours[n];
  if (id === undefined) throw new Error('The catalog has run out of parts for this shop.');
  return id;
};

beforeAll(async () => {
  [carza, outsider, owner, shopAdmin, staff, rivalOwner, pendingOwner, pendingStaff] =
    await Promise.all([
      createCarzaAdmin('partscarza'),
      createUser('partsoutsider'),
      createUser('partsowner'),
      createUser('partsadmin'),
      createUser('partsstaff'),
      createUser('partsrival'),
      createUser('partspending'),
      createUser('partspendingstaff'),
    ]);
  [shop, rival, pending] = await Promise.all([
    createPartsShop(owner),
    createPartsShop(rivalOwner),
    createPartsShop(pendingOwner, { status: 'pending' }),
  ]);
  await Promise.all([
    addMember(shop.id, shopAdmin, 'admin'),
    addMember(shop.id, staff, 'staff'),
    addMember(pending.id, pendingStaff, 'staff'),
  ]);

  // The catalog is seeded by a migration and is never empty. Read past RLS: which parts anyone has
  // priced (the seed's sample shops included) is not something one member can see.
  const [{ data: parts, error }, { data: priced, error: pErr }] = await Promise.all([
    admin.from('parts').select('id, slug').is('carza_price_cents', null).order('id'),
    admin.from('part_offers').select('part_id'),
  ]);
  if (error || pErr) throw error ?? pErr;
  const taken = new Set((priced ?? []).map((o) => o.part_id));
  catalog = (parts ?? []).map((p) => p.id);
  const unpriced = catalog.find((id) => !taken.has(id));
  if (unpriced === undefined) throw new Error('Every catalog part has a price already.');
  summaryPart = unpriced;
});
afterAll(cleanup);

const hostOf = (website: string) => new URL(website).host;
const linkOn = (s: Shop, path = 'x') => `${s.website}/${path}`;

/** The shop as the database holds it (read past RLS, for arranging and for checking what was written). */
const shopRow = async (id: string) => {
  const { data, error } = await admin
    .from('parts_shops')
    .select('*')
    .eq('dealership_id', id)
    .single();
  if (error) throw error;
  return data;
};
const statusOf = async (id: string) => (await shopRow(id)).status;

/** How many rows `as` gets when reading a shop page by its business's id, and by its slug. */
const sees = async (as: Client, id: string, slug: string) => ({
  byId:
    (await as.from('parts_shops').select('dealership_id').eq('dealership_id', id)).data?.length ??
    0,
  bySlug: (await as.from('parts_shops').select('dealership_id').eq('slug', slug)).data?.length ?? 0,
});

/** `as` puts a price on a part for a shop. */
const addOffer = (as: Client, dealershipId: string, partId: number, url: string, price = 12_999) =>
  as
    .from('part_offers')
    .insert({ dealership_id: dealershipId, part_id: partId, price_cents: price, url })
    .select('id')
    .single();

/** The offers of this shop on these parts that `as` reads through the table. */
const offersSeen = async (as: Client, dealershipId: string, partIds: number[]) =>
  (
    await as
      .from('part_offers')
      .select('id, dealership_id, part_id, price_cents, url')
      .eq('dealership_id', dealershipId)
      .in('part_id', partIds)
  ).data ?? [];

/** The offers of this shop stored on these parts (read past RLS: what was written, whoever can see it). */
const offersStored = async (dealershipId: string, partIds: number[]) =>
  (
    await admin
      .from('part_offers')
      .select('id, price_cents, url')
      .eq('dealership_id', dealershipId)
      .in('part_id', partIds)
  ).data ?? [];

/** Every state in which a shop page is not public. */
const UNLISTED = [
  ['pending', false],
  ['needs_info', false],
  ['rejected', false],
  ['suspended', false],
  ['verified', true],
] as const;

describe('applying', () => {
  const businessesOf = async (user: TestUser) => ({
    member:
      (await admin.from('dealership_members').select('dealership_id').eq('user_id', user.id))
        .data ?? [],
    made: (await admin.from('dealerships').select('id').eq('created_by', user.id)).data ?? [],
  });

  it('makes a business that sells no cars, its owner, a waiting shop and a parts application', async () => {
    const applicant = await createUser('partsapplicant');
    const sent = partsApplication();
    const { data: id, error } = await applicant.client.rpc('submit_parts_application', sent);
    expect(error).toBeNull();
    deleteAfterwards(id!);

    // All of it is the applicant's to read.
    const business = await applicant.client
      .from('dealerships')
      .select('slug, name, verification_status, website')
      .eq('id', id!)
      .single();
    expect(business.data).toEqual({
      slug: expect.any(String),
      name: sent.p_name,
      // Empty, not 'pending': it has not applied to sell cars.
      verification_status: null,
      website: sent.p_website,
    });
    const page = await applicant.client
      .from('parts_shops')
      .select('slug, name, status, paused, categories, postal_code, city, region, website')
      .eq('dealership_id', id!)
      .single();
    expect(page.data).toEqual({
      slug: business.data?.slug,
      name: sent.p_name,
      status: 'pending',
      paused: false,
      categories: ['brakes'],
      postal_code: '10001',
      city: 'New York',
      region: 'NY',
      // Carza has not looked at the website yet, so the page does not show it.
      website: null,
    });
    const application = await applicant.client
      .from('shop_applications')
      .select('kind, legal_name, approved_at')
      .eq('dealership_id', id!);
    expect(application.data).toEqual([
      { kind: 'parts', legal_name: sent.p_legal_name, approved_at: null },
    ]);
    // Read past RLS: the whole team of the new business, not only the rows the applicant may see.
    const team = await admin
      .from('dealership_members')
      .select('user_id, role')
      .eq('dealership_id', id!);
    expect(team.data).toEqual([{ user_id: applicant.id, role: 'owner' }]);
  });

  it('needs an account that is signed in and has confirmed its email', async () => {
    const visitor = await anon().rpc('submit_parts_application', partsApplication());
    expect(visitor.error?.code).toBe('42501');

    const unconfirmed = await createUnconfirmedUser('partsunconfirmed');
    const early = await unconfirmed.client.rpc('submit_parts_application', partsApplication());
    expect(early.error?.code).toBe('42501');
    expect(early.error?.message).toMatch(/Confirm your email/);
    expect(await businessesOf(unconfirmed)).toEqual({ member: [], made: [] });
  });

  it('needs a website that is a plain host name, and leaves nothing half-made', async () => {
    const applicant = await createUser('partsbadsite');
    for (const p_website of [
      '',
      '   ',
      'https://203.0.113.7',
      'https://user@site.example',
      'https://site.example:8443',
    ]) {
      const { error } = await applicant.client.rpc(
        'submit_parts_application',
        partsApplication({ p_website }),
      );
      expect(error?.code, p_website).toBe('22023');
      expect(error?.message, p_website).toMatch(/website/);
    }
    expect(await businessesOf(applicant)).toEqual({ member: [], made: [] });
  });

  it('takes one open application per owner', async () => {
    const again = await pendingOwner.client.rpc('submit_parts_application', partsApplication());
    expect(again.error?.code).toBe('P0001');
    expect(again.error?.message).toMatch(/already have a parts shop application/);
    expect((await businessesOf(pendingOwner)).member).toEqual([{ dealership_id: pending.id }]);
  });

  it('keeps the categories once each, in the catalog’s order', async () => {
    const applicant = await createUser('partscategories');
    const { id } = await createPartsShop(applicant, {
      status: 'pending',
      application: { p_categories: ['brakes', 'wheels_tires', 'tuning', 'brakes'] },
    });
    const { data } = await applicant.client
      .from('parts_shops')
      .select('categories')
      .eq('dealership_id', id)
      .single();
    expect(data?.categories).toEqual(['tuning', 'wheels_tires', 'brakes']);
  });
});

describe('correcting an application', () => {
  it('is for the owner only, while the application is open, and sends it back to Carza', async () => {
    const applicant = await createUser('partscorrect');
    const colleague = await createUser('partscorrectadmin');
    const { id } = await createPartsShop(applicant, { status: 'pending' });
    await addMember(id, colleague, 'admin');
    const correct = (as: Client, details = partsApplication()) =>
      as.rpc('update_parts_application', { p_dealership_id: id, ...details });

    const before = await shopRow(id);
    for (const other of [colleague, outsider, rivalOwner, carza])
      expect((await correct(other.client)).error?.code).toBe('42501');
    expect((await correct(anon())).error?.code).toBe('42501');
    expect(await shopRow(id)).toEqual(before);

    // The owner, while it waits.
    const next = partsApplication({ p_description: 'OEM and performance brakes.' });
    expect((await correct(applicant.client, next)).error).toBeNull();
    const page = await applicant.client
      .from('parts_shops')
      .select('name, description, status')
      .eq('dealership_id', id)
      .single();
    expect(page.data).toEqual({
      name: next.p_name,
      description: 'OEM and performance brakes.',
      status: 'pending',
    });

    // Sent back by Carza for more: correcting it puts it back in the queue.
    await setPartsShop(id, 'needs_info');
    expect((await correct(applicant.client)).error).toBeNull();
    expect(await statusOf(id)).toBe('pending');

    // Once Carza has approved it, it is no longer the applicant's to change.
    await setPartsShop(id, 'verified');
    expect((await correct(applicant.client)).error?.code).toBe('42501');
    expect(await statusOf(id)).toBe('verified');
  });

  it('is not for a shop that was added to a dealership: refused, and nothing is written', async () => {
    const boss = await createUser('partsdealerboss');
    const business = await createDealership(boss);
    // Given a parts shop as the database owner (add_parts_shop has its own tests). Whatever is sent,
    // the database takes the slug from the business and the place from the ZIP.
    const shopName = `Test Parts Counter ${randomUUID().slice(0, 6)}`;
    const made = await admin.from('parts_shops').insert({
      dealership_id: business,
      name: shopName,
      categories: ['brakes'],
      postal_code: '10001',
      slug: 'from-the-business',
      city: '-',
      region: '-',
      location: 'SRID=4326;POINT(0 0)',
    });
    expect(made.error).toBeNull();
    const applied = await admin.from('shop_applications').insert({
      dealership_id: business,
      kind: 'parts',
      legal_name: `${shopName} LLC`,
      registration_state: 'NY',
      representative_name: 'Test Owner',
      representative_title: 'Parts Manager',
    });
    expect(applied.error).toBeNull();

    const own = 'name, phone, website, verification_status';
    const before = await boss.client.from('dealerships').select(own).eq('id', business).single();
    expect(before.data?.verification_status).toBe('verified');
    const shop = 'name, description, status';
    const page = () => boss.client.from('parts_shops').select(shop).eq('dealership_id', business);
    const listed = (await page().single()).data;

    // The whole application rewrites the business it is sent for: right for a shop that is all its
    // business is, and for no other. (A shop that was added has update_added_parts_shop.)
    const { error } = await boss.client.rpc('update_parts_application', {
      p_dealership_id: business,
      ...partsApplication({
        p_phone: '(212) 555-0177',
        p_website: 'https://elsewhere.example',
        p_description: 'Brakes for every make.',
      }),
    });
    expect(error?.code).toBe('42501');

    expect((await page().single()).data).toEqual(listed);
    const after = await boss.client.from('dealerships').select(own).eq('id', business).single();
    expect(after.data).toEqual(before.data);
  });
});

describe('who sees a shop page', () => {
  it('is seen by its own team and Carza only while it waits, is sent back, declined, suspended or paused', async () => {
    const applicant = await createUser('partsstates');
    const hire = await createUser('partsstateshire');
    const { id } = await createPartsShop(applicant, { status: 'pending' });
    await addMember(id, hire, 'staff');
    const { slug } = await shopRow(id);

    for (const [status, paused] of UNLISTED) {
      await setPartsShop(id, status, paused);
      const state = paused ? 'paused' : status;
      for (const stranger of [anon(), outsider.client, rivalOwner.client])
        expect(await sees(stranger, id, slug), state).toEqual({ byId: 0, bySlug: 0 });
      for (const insider of [applicant.client, hire.client, carza.client])
        expect(await sees(insider, id, slug), state).toEqual({ byId: 1, bySlug: 1 });
    }
  });

  it('a listed shop is everyone’s to read, with nothing private on it, and its business stays private', async () => {
    const { slug } = await shopRow(shop.id);
    for (const reader of [anon(), outsider.client, rivalOwner.client, staff.client, carza.client])
      expect(await sees(reader, shop.id, slug)).toEqual({ byId: 1, bySlug: 1 });

    const { data: page } = await anon()
      .from('parts_shops')
      .select('*')
      .eq('dealership_id', shop.id)
      .single();
    expect(page).toMatchObject({ slug, status: 'verified', website: shop.website });
    expect(page).not.toHaveProperty('email');
    expect(page).not.toHaveProperty('address_line1');

    // The business behind a parts-only shop is not a dealership: its own row is not public.
    for (const stranger of [anon(), outsider.client]) {
      const business = await stranger
        .from('dealerships')
        .select('id, phone, email, address_line1')
        .eq('id', shop.id);
      expect(business.data ?? []).toEqual([]);
    }
  });

  it('what the business told Carza is read by its owner and Carza only', async () => {
    const read = (as: Client) =>
      as
        .from('shop_applications')
        .select('dealership_id, legal_name, registration_number')
        .eq('dealership_id', shop.id);
    for (const reader of [owner, carza]) expect((await read(reader.client)).data).toHaveLength(1);
    for (const other of [shopAdmin, staff, rivalOwner, outsider])
      expect((await read(other.client)).data).toEqual([]);
    expect((await read(anon())).data ?? []).toEqual([]);
  });
});

describe('editing a shop page', () => {
  it('its owner and admins change what is theirs; staff and outsiders change nothing', async () => {
    const [boss, deputy, hand] = await Promise.all([
      createUser('partseditowner'),
      createUser('partseditadmin'),
      createUser('partseditstaff'),
    ]);
    const { id } = await createPartsShop(boss);
    await Promise.all([addMember(id, deputy, 'admin'), addMember(id, hand, 'staff')]);
    const mine = 'description, categories, phone, paused';
    const edit = (as: Client, values: Record<string, unknown>) =>
      as
        .from('parts_shops')
        .update(values as never)
        .eq('dealership_id', id)
        .select(mine);

    const byOwner = await edit(boss.client, {
      description: 'Brake kits and pads.',
      categories: ['brakes', 'tuning'],
      phone: '(212) 555-0111',
      paused: true,
    });
    expect(byOwner.error).toBeNull();
    expect(byOwner.data).toEqual([
      {
        description: 'Brake kits and pads.',
        categories: ['tuning', 'brakes'],
        phone: '(212) 555-0111',
        paused: true,
      },
    ]);
    const byAdmin = await edit(deputy.client, { description: 'Brakes only.', paused: false });
    expect(byAdmin.data).toEqual([
      {
        description: 'Brakes only.',
        categories: ['tuning', 'brakes'],
        phone: '(212) 555-0111',
        paused: false,
      },
    ]);

    const before = await shopRow(id);
    for (const other of [hand, outsider, rivalOwner]) {
      for (const values of [
        { description: 'Edited.' },
        { categories: ['engine'] },
        { phone: '(212) 555-0999' },
        { postal_code: '78745' },
        { paused: true },
      ])
        expect((await edit(other.client, values)).data ?? [], JSON.stringify(values)).toEqual([]);
    }
    expect(await shopRow(id)).toEqual(before);
  });

  it('nobody can change its name, slug, standing or website through the table, not even its owner', async () => {
    const before = await shopRow(shop.id);
    const notTheirs = {
      name: 'Carza Official Parts',
      slug: 'carza-official-parts',
      status: 'pending',
      website: 'https://elsewhere.example',
    };
    for (const writer of [owner, shopAdmin, carza])
      for (const [column, value] of Object.entries(notTheirs)) {
        // `never`: the types allow these columns; the database is what refuses them.
        const attempt = await writer.client
          .from('parts_shops')
          .update({ [column]: value } as never)
          .eq('dealership_id', shop.id);
        expect(attempt.error?.code, column).toBe('42501');
      }
    expect(await shopRow(shop.id)).toEqual(before);
  });

  it('an application is not edited through the table', async () => {
    const before = await shopRow(pending.id);
    const attempt = await pendingOwner.client
      .from('parts_shops')
      .update({ description: 'Edited before approval.' })
      .eq('dealership_id', pending.id)
      .select('dealership_id');
    expect(attempt.data ?? []).toEqual([]);
    expect(await shopRow(pending.id)).toEqual(before);
  });

  it('a new ZIP code moves it, from our own table; one we do not know is refused', async () => {
    const mover = await createUser('partsmover');
    const { id } = await createPartsShop(mover);
    const moved = await mover.client
      .from('parts_shops')
      .update({ postal_code: '78745' })
      .eq('dealership_id', id)
      .select('postal_code, city, region');
    expect(moved.data).toEqual([{ postal_code: '78745', city: 'Austin', region: 'TX' }]);

    const unknown = await mover.client
      .from('parts_shops')
      .update({ postal_code: '00000' })
      .eq('dealership_id', id);
    expect(unknown.error?.code).toBe('22023');
    expect(await shopRow(id)).toMatchObject({ postal_code: '78745', city: 'Austin', region: 'TX' });
  });
});

describe('prices', () => {
  it('the owner and staff of an approved shop add one; an outsider and a shop still waiting cannot', async () => {
    const [a, b, c] = [freshPart(shop.id), freshPart(shop.id), freshPart(shop.id)];
    const d = freshPart(pending.id);
    expect((await addOffer(owner.client, shop.id, a, linkOn(shop))).error).toBeNull();
    expect((await addOffer(staff.client, shop.id, b, linkOn(shop))).error).toBeNull();

    expect((await addOffer(outsider.client, shop.id, c, linkOn(shop))).error?.code).toBe('42501');
    for (const member of [pendingOwner, pendingStaff])
      expect((await addOffer(member.client, pending.id, d, linkOn(pending))).error?.code).toBe(
        '42501',
      );
    expect(await offersStored(shop.id, [a, b, c])).toHaveLength(2);
    expect(await offersStored(pending.id, [d])).toEqual([]);
  });

  it('who added a price is not readable through the API; the rest of the row is', async () => {
    const part = freshPart(shop.id);
    const { data: made } = await addOffer(staff.client, shop.id, part, linkOn(shop));
    for (const reader of [owner.client, staff.client, carza.client, anon()]) {
      const who = await reader.from('part_offers').select('created_by').eq('id', made!.id);
      expect(who.error?.code).toBe('42501');
      const row = await reader
        .from('part_offers')
        .select('id, dealership_id, part_id, price_cents, url, created_at, updated_at')
        .eq('id', made!.id);
      expect(row.error).toBeNull();
      expect(row.data).toEqual([expect.objectContaining({ id: made!.id, part_id: part })]);
    }
  });

  it('a link must be an https page on the shop’s own host, with or without www: look-alikes and subdomains are refused', async () => {
    const host = hostOf(shop.website);
    const refused = [
      [`https://${hostOf(rival.website)}/x`, '22023'],
      [`https://evil-${host}/x`, '22023'],
      [`https://${host}.evil.example/x`, '22023'],
      [`https://${host}@evil.example/x`, '22023'],
      // A subdomain is another site: a store there gives that as its website.
      [`https://shop.${host}/x`, '22023'],
      [`http://${host}/x`, '23514'],
      [`https://${host}/brake pads`, '23514'],
    ] as const;
    const tried: number[] = [];
    for (const [url, code] of refused) {
      const part = freshPart(shop.id);
      tried.push(part);
      expect((await addOffer(owner.client, shop.id, part, url)).error?.code, url).toBe(code);
    }
    expect(await offersStored(shop.id, tried)).toEqual([]);

    const { error } = await addOffer(
      owner.client,
      shop.id,
      freshPart(shop.id),
      `https://www.${host}/x`,
    );
    expect(error).toBeNull();
  });

  it('a business whose website is a page on a shared site is kept to that page', async () => {
    const tag = randomUUID().slice(0, 6);
    const boss = await createUser('partspage');
    const market = `market-${tag}.example`;
    const page = `https://${market}/str/shop-${tag}`;
    const paged = await createPartsShop(boss, { application: { p_website: page } });

    for (const url of [
      page,
      `${page}/item-1`,
      `${page}?ref=carza`,
      `https://www.${market}/str/shop-${tag}/x`,
    ]) {
      const { error } = await addOffer(boss.client, paged.id, freshPart(paged.id), url);
      expect(error, url).toBeNull();
    }

    const refused = [
      [`https://${market}/itm/other`, '22023'],
      [`https://${market}/str/shop-${tag}-outlet/x`, '22023'],
      [`https://${market}/str`, '22023'],
      [`https://${market}/`, '22023'],
      [`https://${market}`, '22023'],
      [`https://${market}/STR/SHOP-${tag.toUpperCase()}/x`, '22023'],
      [`https://shop.${market}/str/shop-${tag}`, '22023'],
      [`https://shop.${market}/str/shop-${tag}/x`, '22023'],
      // Under the page as written, but a browser climbs out of it: the link's own format refuses it.
      [`${page}/../../itm/1`, '23514'],
      [`${page}/%2e%2e/itm/1`, '23514'],
    ] as const;
    const tried: number[] = [];
    for (const [url, code] of refused) {
      const part = freshPart(paged.id);
      tried.push(part);
      expect((await addOffer(boss.client, paged.id, part, url)).error?.code, url).toBe(code);
    }
    expect(await offersStored(paged.id, tried)).toEqual([]);
  });

  it('a link reads one way only: backslashes, dot steps, encoded dots and slashes and non-ASCII are refused', async () => {
    const boss = await createUser('partsformat');
    const own = await createPartsShop(boss);
    const site = own.website;
    const refused = [
      `${site}/a\\b`,
      `${site}/a/../b`,
      `${site}/a/./b`,
      `${site}/a/..`,
      `${site}/%2e%2e/b`,
      `${site}/a%2Fb`,
      `${site}/a%5cb`,
      `${site}/bremsbeläge`,
    ];
    const tried: number[] = [];
    for (const url of refused) {
      const part = freshPart(own.id);
      tried.push(part);
      expect((await addOffer(boss.client, own.id, part, url)).error?.code, url).toBe('23514');
    }
    expect(await offersStored(own.id, tried)).toEqual([]);

    // Dots that are not a step of their own are fine.
    for (const url of [`${site}/v1.2/part.html?size=1.5`, `${site}/a..b/c.d`]) {
      const { error } = await addOffer(boss.client, own.id, freshPart(own.id), url);
      expect(error, url).toBeNull();
    }
  });

  it('a price is at least one cent and at most $100,000', async () => {
    for (const price of [0, 10_000_001]) {
      const part = freshPart(shop.id);
      expect((await addOffer(owner.client, shop.id, part, linkOn(shop), price)).error?.code).toBe(
        '23514',
      );
      expect(await offersStored(shop.id, [part])).toEqual([]);
    }
    for (const price of [1, 10_000_000]) {
      const { data, error } = await owner.client
        .from('part_offers')
        .insert({
          dealership_id: shop.id,
          part_id: freshPart(shop.id),
          price_cents: price,
          url: linkOn(shop),
        })
        .select('price_cents')
        .single();
      expect(error).toBeNull();
      expect(data).toEqual({ price_cents: price });
    }
  });

  it('one price per shop per part; an update changes the price and link, never the part or the shop', async () => {
    const [part, other] = [freshPart(shop.id), freshPart(shop.id)];
    const { data: made } = await addOffer(owner.client, shop.id, part, linkOn(shop));
    expect((await addOffer(staff.client, shop.id, part, linkOn(shop, 'y'))).error?.code).toBe(
      '23505',
    );

    const changed = await owner.client
      .from('part_offers')
      .update({ price_cents: 8_888, url: linkOn(shop, 'pads') })
      .eq('id', made!.id)
      .select('price_cents, url');
    expect(changed.data).toEqual([{ price_cents: 8_888, url: linkOn(shop, 'pads') }]);

    for (const values of [{ part_id: other }, { dealership_id: rival.id }]) {
      const moved = await owner.client.from('part_offers').update(values).eq('id', made!.id);
      // Not a column anyone may update (the grant is for the price and the link only).
      expect(moved.error?.code, JSON.stringify(values)).toBe('42501');
    }
    expect(await offersStored(shop.id, [part, other])).toEqual([
      { id: made!.id, price_cents: 8_888, url: linkOn(shop, 'pads') },
    ]);
  });

  it('staff change and remove a price; an outsider’s change or removal does nothing', async () => {
    const part = freshPart(shop.id);
    const { data: made } = await addOffer(owner.client, shop.id, part, linkOn(shop));

    for (const other of [outsider, rivalOwner, pendingOwner]) {
      const changed = await other.client
        .from('part_offers')
        .update({ price_cents: 1 })
        .eq('id', made!.id)
        .select('id');
      expect(changed.data ?? []).toEqual([]);
      const removed = await other.client
        .from('part_offers')
        .delete()
        .eq('id', made!.id)
        .select('id');
      expect(removed.data ?? []).toEqual([]);
    }
    expect(await offersStored(shop.id, [part])).toEqual([
      { id: made!.id, price_cents: 12_999, url: linkOn(shop) },
    ]);

    const changed = await staff.client
      .from('part_offers')
      .update({ price_cents: 9_999 })
      .eq('id', made!.id)
      .select('price_cents');
    expect(changed.data).toEqual([{ price_cents: 9_999 }]);
    const removed = await staff.client.from('part_offers').delete().eq('id', made!.id).select('id');
    expect(removed.data).toEqual([{ id: made!.id }]);
    expect(await offersStored(shop.id, [part])).toEqual([]);
  });

  it('the public sees a listed shop’s prices: not while it is paused, waiting or suspended', async () => {
    const boss = await createUser('partspublic');
    const listed = await createPartsShop(boss);
    const part = freshPart(listed.id);
    const { data: made } = await addOffer(boss.client, listed.id, part, linkOn(listed));
    const publicly = async () => (await offersSeen(anon(), listed.id, [part])).map((o) => o.id);

    expect(await publicly()).toEqual([made!.id]);
    expect(await offersSeen(outsider.client, listed.id, [part])).toHaveLength(1);

    const pause = (paused: boolean) =>
      boss.client.from('parts_shops').update({ paused }).eq('dealership_id', listed.id);
    expect((await pause(true)).error).toBeNull();
    expect(await publicly()).toEqual([]);
    expect(await offersSeen(outsider.client, listed.id, [part])).toEqual([]);
    expect((await pause(false)).error).toBeNull();
    expect(await publicly()).toEqual([made!.id]);

    for (const status of ['pending', 'needs_info', 'rejected', 'suspended'] as const) {
      await setPartsShop(listed.id, status);
      expect(await publicly(), status).toEqual([]);
      expect(await offersSeen(outsider.client, listed.id, [part]), status).toEqual([]);
    }
  });

  it('a new website hides the prices until Carza has reviewed it and the links are on it', async () => {
    const boss = await createUser('partsnewsite');
    const moving = await createPartsShop(boss);
    const part = freshPart(moving.id);
    const { data: made } = await addOffer(boss.client, moving.id, part, linkOn(moving));
    const publicly = async () => (await offersSeen(anon(), moving.id, [part])).map((o) => o.id);
    expect(await publicly()).toEqual([made!.id]);

    const newSite = `https://moved-${randomUUID().slice(0, 6)}.example`;
    const moved = await boss.client
      .from('dealerships')
      .update({ website: newSite })
      .eq('id', moving.id)
      .select('id');
    expect(moved.data).toHaveLength(1);
    expect(await publicly()).toEqual([]);

    // Carza looks at the new website: the old link is still not on it.
    const reviewed = await reviewShop(carza, moving.id, 'review_website', { p_kind: 'parts' });
    expect(reviewed.error).toBeNull();
    expect(await publicly()).toEqual([]);

    // The team points the price at the new website: it is back.
    const fixed = await boss.client
      .from('part_offers')
      .update({ url: `${newSite}/x` })
      .eq('id', made!.id)
      .select('id');
    expect(fixed.data).toHaveLength(1);
    expect(await publicly()).toEqual([made!.id]);
  });

  it('the team still reads its own hidden prices, and Carza reads every price', async () => {
    const boss = await createUser('partshidden');
    const hand = await createUser('partshiddenstaff');
    const hidden = await createPartsShop(boss);
    await addMember(hidden.id, hand, 'staff');
    const part = freshPart(hidden.id);
    await addOffer(boss.client, hidden.id, part, linkOn(hidden));
    await setPartsShop(hidden.id, 'verified', true);

    expect(await offersSeen(anon(), hidden.id, [part])).toEqual([]);
    for (const insider of [boss, hand, carza])
      expect(await offersSeen(insider.client, hidden.id, [part])).toHaveLength(1);
    // Suspended as well.
    await setPartsShop(hidden.id, 'suspended');
    for (const insider of [boss, hand, carza])
      expect(await offersSeen(insider.client, hidden.id, [part])).toHaveLength(1);
  });

  it('the summary by part counts only what the public sees, for everyone alike', async () => {
    const boss = await createUser('partssummary');
    const quiet = await createPartsShop(boss);
    const part = summaryPart;
    expect((await addOffer(owner.client, shop.id, part, linkOn(shop), 5_000)).error).toBeNull();
    expect(
      (await addOffer(rivalOwner.client, rival.id, part, linkOn(rival), 4_000)).error,
    ).toBeNull();
    // Cheaper still, from a shop that is paused.
    expect((await addOffer(boss.client, quiet.id, part, linkOn(quiet), 1_000)).error).toBeNull();
    await boss.client.from('parts_shops').update({ paused: true }).eq('dealership_id', quiet.id);

    const summary = async (as: Client) => {
      const { data, error } = await as.rpc('part_offer_summary');
      expect(error).toBeNull();
      return (data ?? []).filter((r) => r.part_id === part);
    };
    const expected = [{ part_id: part, from_cents: 4_000, sellers: 2 }];
    expect(await summary(anon())).toEqual(expected);
    // The paused shop's own team, and Carza, get exactly what everyone gets.
    for (const as of [boss, outsider, owner, carza])
      expect(await summary(as.client)).toEqual(expected);
  });

  it('what Carza sells itself is Carza’s alone to price: everyone reads Carza’s price, and no shop puts its own on the part', async () => {
    // The first, from the migration: the air freshener, at $9.99, with Carza's own picture.
    const own = await anon()
      .from('parts')
      .select('id, slug, brand, carza_price_cents, photo')
      .not('carza_price_cents', 'is', null);
    expect(own.error).toBeNull();
    expect(own.data).toEqual([
      {
        id: expect.any(Number),
        slug: 'carza-air-freshener',
        brand: 'Carza',
        carza_price_cents: 999,
        photo: 'carza-air-freshener.jpg',
      },
    ]);
    const part = own.data![0]!.id;
    // It is listed for every car, with no years.
    const fits = await anon()
      .from('part_fitments')
      .select('make_id, model_id, year_from, year_to')
      .eq('part_id', part);
    expect(fits.data).toEqual([{ make_id: null, model_id: null, year_from: null, year_to: null }]);

    // An approved shop's team is refused, in words the price form can show; so is a write past RLS.
    for (const writer of [owner.client, staff.client, admin]) {
      const refused = await addOffer(writer, shop.id, part, linkOn(shop, 'air-freshener'), 500);
      expect(refused.error).toMatchObject({
        code: '22023',
        message: 'Carza sells this part itself.',
      });
    }
    expect(await offersStored(shop.id, [part])).toEqual([]);
    const { data: summary } = await anon().rpc('part_offer_summary');
    expect((summary ?? []).filter((r) => r.part_id === part)).toEqual([]);

    // Nobody changes Carza's price or picture through the API, or makes another part Carza's.
    const other = freshPart(shop.id);
    for (const as of [anon(), outsider.client, owner.client, carza.client]) {
      await as.from('parts').update({ carza_price_cents: 1, photo: 'x.jpg' }).eq('id', part);
      await as.from('parts').update({ carza_price_cents: 1 }).eq('id', other);
    }
    const { data: after } = await admin
      .from('parts')
      .select('id, carza_price_cents, photo')
      .in('id', [part, other])
      .order('carza_price_cents', { nullsFirst: false });
    expect(after).toEqual([
      { id: part, carza_price_cents: 999, photo: 'carza-air-freshener.jpg' },
      { id: other, carza_price_cents: null, photo: null },
    ]);
  });

  it('the catalog takes only a price Carza could ask, a picture’s plain file name, and a picture only with a price', async () => {
    // Written past RLS, as a migration would: the table's own checks are what refuse these.
    const part = freshPart(shop.id);
    const set = (values: { carza_price_cents?: number; photo?: string }) =>
      admin.from('parts').update(values).eq('id', part).select('id');
    const refusedBy = async (values: Parameters<typeof set>[0], check: string) => {
      const { error } = await set(values);
      expect(error?.code, JSON.stringify(values)).toBe('23514');
      expect(error?.message, JSON.stringify(values)).toContain(`"${check}"`);
    };
    for (const cents of [0, -1, 10_000_001])
      await refusedBy({ carza_price_cents: cents }, 'parts_carza_price_cents_check');
    for (const photo of [
      '',
      '../logo.jpg',
      'a/b.jpg',
      'https://example.com/a.jpg',
      'photo.svg',
      'Photo.JPG',
      'a b.jpg',
      'a.jpg?x=1',
    ])
      await refusedBy({ carza_price_cents: 500, photo }, 'parts_photo_check');
    // A picture is Carza's picture of what Carza sells: not on a part it doesn't.
    await refusedBy({ photo: 'some-part.jpg' }, 'parts_photo_is_carzas');
    const { data: after } = await admin
      .from('parts')
      .select('carza_price_cents, photo')
      .eq('id', part)
      .single();
    expect(after).toEqual({ carza_price_cents: null, photo: null });
  });

  it('once Carza suspends a shop, its team can no longer add, change or remove prices', async () => {
    const boss = await createUser('partssuspended');
    const hand = await createUser('partssuspendedstaff');
    const gone = await createPartsShop(boss);
    await addMember(gone.id, hand, 'staff');
    const [kept, next] = [freshPart(gone.id), freshPart(gone.id)];
    const { data: made } = await addOffer(boss.client, gone.id, kept, linkOn(gone));

    const suspended = await reviewShop(carza, gone.id, 'suspend', {
      p_kind: 'parts',
      p_message: 'Prices under review.',
    });
    expect(suspended.data).toBe('suspended');

    for (const member of [boss, hand]) {
      expect((await addOffer(member.client, gone.id, next, linkOn(gone))).error?.code).toBe(
        '42501',
      );
      const changed = await member.client
        .from('part_offers')
        .update({ price_cents: 1 })
        .eq('id', made!.id)
        .select('id');
      expect(changed.data ?? []).toEqual([]);
      const removed = await member.client
        .from('part_offers')
        .delete()
        .eq('id', made!.id)
        .select('id');
      expect(removed.data ?? []).toEqual([]);
    }
    expect(await offersStored(gone.id, [kept, next])).toEqual([
      { id: made!.id, price_cents: 12_999, url: linkOn(gone) },
    ]);
  });

  it('a shop writes prices three hundred times an hour at most; Carza can still remove one after that', async () => {
    const boss = await createUser('partslimit');
    const busy = await createPartsShop(boss);
    const part = freshPart(busy.id);
    // Arranged as the database owner, so it does not count towards the shop's allowance.
    const { data: made, error } = await admin
      .from('part_offers')
      .insert({ dealership_id: busy.id, part_id: part, price_cents: 100, url: linkOn(busy) })
      .select('id')
      .single();
    if (error) throw error;

    for (let n = 1; n <= 300; n++) {
      const write = await boss.client
        .from('part_offers')
        .update({ price_cents: 100 + n })
        .eq('id', made.id)
        .select('id');
      expect(write.error, `write ${n}`).toBeNull();
      expect(write.data, `write ${n}`).toHaveLength(1);
    }
    const next = await boss.client
      .from('part_offers')
      .update({ price_cents: 1_000 })
      .eq('id', made.id);
    expect(next.error?.code).toBe('CZ429');
    expect(await offersStored(busy.id, [part])).toEqual([
      { id: made.id, price_cents: 400, url: linkOn(busy) },
    ]);

    // The shop's allowance is used up; Carza's removal is not counted against it.
    const removed = await carza.client.from('part_offers').delete().eq('id', made.id).select('id');
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([{ id: made.id }]);
    expect(await offersStored(busy.id, [part])).toEqual([]);
  }, 120_000);

  it('Carza removes one price: it is gone for the public and the shop, and the shop’s record says Carza did it', async () => {
    const [boss, hand] = await Promise.all([
      createUser('partstakedown'),
      createUser('partstakedownstaff'),
    ]);
    const listed = await createPartsShop(boss);
    await addMember(listed.id, hand, 'staff');
    const [removedPart, keptPart] = [freshPart(listed.id), freshPart(listed.id)];
    const { data: made } = await addOffer(boss.client, listed.id, removedPart, linkOn(listed));
    const { data: kept } = await addOffer(boss.client, listed.id, keptPart, linkOn(listed));

    const removed = await carza.client.from('part_offers').delete().eq('id', made!.id).select('id');
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([{ id: made!.id }]);

    // That one price only: the shop's other price stays, for everyone.
    for (const reader of [anon(), outsider.client, boss.client, hand.client])
      expect(
        (await offersSeen(reader, listed.id, [removedPart, keptPart])).map((o) => o.id),
      ).toEqual([kept!.id]);
    for (const member of [boss, hand]) {
      const { data } = await member.client
        .from('dealership_audit_log')
        .select('action, summary')
        .eq('dealership_id', listed.id)
        .eq('entity_type', 'part_offer')
        .eq('entity_id', made!.id)
        .eq('action', 'part_offer.removed');
      expect(data).toEqual([
        {
          action: 'part_offer.removed',
          summary: expect.stringMatching(/^Price removed by Carza for /),
        },
      ]);
    }
  });

  it('Carza never adds or changes a shop’s price', async () => {
    const boss = await createUser('partsnocarzawrite');
    const listed = await createPartsShop(boss);
    const [part, other] = [freshPart(listed.id), freshPart(listed.id)];
    const { data: made } = await addOffer(boss.client, listed.id, part, linkOn(listed));

    expect((await addOffer(carza.client, listed.id, other, linkOn(listed))).error?.code).toBe(
      '42501',
    );
    const changed = await carza.client
      .from('part_offers')
      .update({ price_cents: 1, url: linkOn(listed, 'elsewhere') })
      .eq('id', made!.id)
      .select('id');
    expect(changed.data ?? []).toEqual([]);
    expect(await offersStored(listed.id, [part, other])).toEqual([
      { id: made!.id, price_cents: 12_999, url: linkOn(listed) },
    ]);
  });

  it('a Carza admin on the shop’s own team gets nothing from Carza’s removal', async () => {
    const boss = await createUser('partsinsiderremove');
    const insider = await createCarzaAdmin('partsinsiderremoveadmin');
    const gone = await createPartsShop(boss);
    await addMember(gone.id, insider, 'staff');
    const part = freshPart(gone.id);
    const { data: made } = await addOffer(boss.client, gone.id, part, linkOn(gone));
    // Suspended: the team's own removal no longer applies, so only Carza's could.
    await setPartsShop(gone.id, 'suspended');

    const own = await insider.client.from('part_offers').delete().eq('id', made!.id).select('id');
    expect(own.data ?? []).toEqual([]);
    expect(await offersStored(gone.id, [part])).toHaveLength(1);

    const byCarza = await carza.client.from('part_offers').delete().eq('id', made!.id).select('id');
    expect(byCarza.data).toEqual([{ id: made!.id }]);
  });

  it('another approved parts shop is an outsider: it adds, changes, removes and reads none of its prices, and edits nothing of its page', async () => {
    const boss = await createUser('partsfirst');
    const first = await createPartsShop(boss);
    const [part, other] = [freshPart(first.id), freshPart(first.id)];
    const { data: made } = await addOffer(boss.client, first.id, part, linkOn(first));
    // Paused: its prices are hidden from everyone but its team and Carza.
    await setPartsShop(first.id, 'verified', true);
    const before = await shopRow(first.id);

    expect((await addOffer(rivalOwner.client, first.id, other, linkOn(first))).error?.code).toBe(
      '42501',
    );
    const changed = await rivalOwner.client
      .from('part_offers')
      .update({ price_cents: 1 })
      .eq('id', made!.id)
      .select('id');
    expect(changed.data ?? []).toEqual([]);
    const removed = await rivalOwner.client
      .from('part_offers')
      .delete()
      .eq('id', made!.id)
      .select('id');
    expect(removed.data ?? []).toEqual([]);
    const edited = await rivalOwner.client
      .from('parts_shops')
      .update({ description: 'Edited by a rival.', paused: false })
      .eq('dealership_id', first.id)
      .select('dealership_id');
    expect(edited.data ?? []).toEqual([]);
    expect(await offersSeen(rivalOwner.client, first.id, [part, other])).toEqual([]);

    expect(await offersStored(first.id, [part, other])).toEqual([
      { id: made!.id, price_cents: 12_999, url: linkOn(first) },
    ]);
    expect(await shopRow(first.id)).toEqual(before);
  });

  it('reinstating a suspended shop brings its prices back, and Carza reads them all meanwhile', async () => {
    const boss = await createUser('partsreinstate');
    const back = await createPartsShop(boss);
    const parts = [freshPart(back.id), freshPart(back.id)];
    const made: string[] = [];
    for (const part of parts)
      made.push((await addOffer(boss.client, back.id, part, linkOn(back, `p${part}`))).data!.id);
    const ids = async (as: Client) =>
      (await offersSeen(as, back.id, parts)).map((o) => o.id).sort();
    const all = [...made].sort();
    expect(await ids(anon())).toEqual(all);

    const suspended = await reviewShop(carza, back.id, 'suspend', {
      p_kind: 'parts',
      p_message: 'Prices under review.',
    });
    expect(suspended.data).toBe('suspended');
    expect(await ids(anon())).toEqual([]);
    expect(await ids(outsider.client)).toEqual([]);
    expect(await ids(carza.client)).toEqual(all);

    expect((await reviewShop(carza, back.id, 'reinstate', { p_kind: 'parts' })).data).toBe(
      'verified',
    );
    expect(await ids(anon())).toEqual(all);
    expect(await ids(outsider.client)).toEqual(all);
  });
});

describe('the app and the database agree on which links are a shop’s own', () => {
  /**
   * Links to try against a shop whose website is `website`: its own host and look-alikes, every way of
   * writing a link that reads two ways, and (for a website that is a page) the paths around the page.
   */
  const linksFor = (website: string) => {
    const h = hostOf(website).replace(/^www\./, '');
    const p = new URL(website).pathname.replace(/\/+$/, '');
    const base = `https://${h}${p}`;
    const links = [
      `${base}/x`,
      `https://www.${h}${p}/x`,
      `https://shop.${h}${p}/x`,
      `https://www.www.${h}${p}/x`,
      `https://evil-${h}${p}/x`,
      `https://${h}.evil.example${p}/x`,
      `https://${h}.${p}/x`,
      `https://${h}@evil.example${p}/x`,
      `https://user@${h}${p}/x`,
      `https://user:pw@${h}${p}/x`,
      `https://${h}:8443${p}/x`,
      `https://${h}:443${p}/x`,
      `http://${h}${p}/x`,
      `HTTPS://${h}${p}/x`,
      `https://${h.toUpperCase()}${p}/x`,
      `https://${h}\\@evil.example${p}/x`,
      `https://evil.example\\@${h}${p}/x`,
      `${base}/a\\b`,
      `${base}/a/../b`,
      `${base}/a/./b`,
      `${base}/a/..`,
      `${base}/x?next=/../admin`,
      `${base}/%2e%2e/b`,
      `${base}/%2E%2E/b`,
      `${base}/a%2Fb`,
      `${base}/a%5Cb`,
      `${base}/%252e%252e/b`,
      `${base}/brake pads`,
      `${base}/a\tb`,
      `${base}/bremsbeläge`,
      `https://bräke-${h}${p}/x`,
      `${base}/${'a'.repeat(500)}`,
      `${base}/${'a'.repeat(499 - base.length)}`,
      'https://a.b',
      `${base}/v1.2/part.html?size=1.5`,
      `${base}/a..b/c.d`,
      `${base}?ref=carza`,
      `${base}#reviews`,
      `https://${h}`,
      `https://${h}/`,
      `https://${h}//x`,
    ];
    if (p !== '')
      links.push(
        base,
        `${base}/`,
        `https://${h}/itm/other`,
        `https://${h}${p}-outlet/x`,
        `https://${h}${p.slice(0, p.lastIndexOf('/'))}`,
        `https://${h}${p.toUpperCase()}/x`,
        `https://${h}/${p}/x`,
        `https://${h}${p}/../../itm/1`,
        `https://${h}${p}/%2e%2e/itm/1`,
      );
    return links;
  };

  /**
   * Each link, as the app answers (`isPartLink && isSameSite`) and as the database does (an insert as
   * the shop's owner: accepted when there is no error). An accepted row is deleted again (as the
   * database owner, cleaning up) so the next link can be tried on the same part.
   */
  const compare = async (as: TestUser, s: Shop) => {
    const part = freshPart(s.id);
    const links = linksFor(s.website);
    expect(links.length).toBeGreaterThanOrEqual(25);
    const answers = new Set<boolean>();
    for (const url of links) {
      const app = isPartLink(url) && isSameSite(url, s.website);
      answers.add(app);
      const { data, error } = await addOffer(as.client, s.id, part, url);
      // A refusal is the link's: not the shop's standing, a duplicate or its allowance.
      if (error) expect.soft(['22023', '23514'], `${url}: ${error.code}`).toContain(error.code);
      if (data) await admin.from('part_offers').delete().eq('id', data.id);
      expect.soft(error === null, url).toBe(app);
    }
    // Not a list the two can only agree on by refusing everything (or taking everything).
    expect(answers).toEqual(new Set([true, false]));
  };

  it('for a business whose website is a whole site', async () => {
    const boss = await createUser('partsparitysite');
    await compare(boss, await createPartsShop(boss));
  });

  it('for a business whose website is a page on a shared site', async () => {
    const tag = randomUUID().slice(0, 6);
    const boss = await createUser('partsparitypage');
    const s = await createPartsShop(boss, {
      application: { p_website: `https://www.market-${tag}.example/str/shop-${tag}/` },
    });
    await compare(boss, s);
  });
});

describe('Carza review', () => {
  const told = async (user: TestUser) =>
    (
      await user.client
        .from('notifications')
        .select('type, data')
        .in('type', ['shop_approved', 'shop_needs_info', 'shop_declined', 'shop_suspended'])
        .order('created_at')
    ).data ?? [];

  it('approves on the version it loaded: listed, with its website, and the owner is told', async () => {
    const applicant = await createUser('partsapprove');
    const { id, website } = await createPartsShop(applicant, { status: 'pending' });

    const approved = await reviewShop(carza, id, 'approve', { p_kind: 'parts' });
    expect(approved.error).toBeNull();
    expect(approved.data).toBe('verified');

    const page = await anon()
      .from('parts_shops')
      .select('status, website')
      .eq('dealership_id', id)
      .single();
    expect(page.data).toEqual({ status: 'verified', website });
    const application = await applicant.client
      .from('shop_applications')
      .select('approved_at')
      .eq('dealership_id', id)
      .single();
    expect(application.data?.approved_at).not.toBeNull();
    // Read past RLS: when Carza looked at the website is not on any member's screen.
    const business = await admin
      .from('dealerships')
      .select('website_reviewed_at')
      .eq('id', id)
      .single();
    expect(business.data?.website_reviewed_at).not.toBeNull();

    expect(await told(applicant)).toEqual([
      {
        type: 'shop_approved',
        data: expect.objectContaining({ kind: 'parts', dealership_id: id }),
      },
    ]);
  });

  it('decides only on what it saw, except to suspend', async () => {
    const applicant = await createUser('partsstale');
    const { id } = await createPartsShop(applicant, { status: 'pending' });
    const seen = await shopReviewVersion(carza, id, 'parts');

    const flip = await applicant.client.rpc('update_parts_application', {
      p_dealership_id: id,
      ...partsApplication({ p_name: 'Totally Different Parts' }),
    });
    expect(flip.error).toBeNull();
    expect(await shopReviewVersion(carza, id, 'parts')).not.toBe(seen);
    const stale = await reviewShop(carza, id, 'approve', { p_kind: 'parts', seen });
    expect(stale.error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('pending');

    // Having looked again, Carza approves; then the shop edits its page, and a suspension on the old
    // view still goes through.
    expect((await reviewShop(carza, id, 'approve', { p_kind: 'parts' })).data).toBe('verified');
    const listed = await shopReviewVersion(carza, id, 'parts');
    await applicant.client
      .from('parts_shops')
      .update({ description: 'Changed since Carza looked.' })
      .eq('dealership_id', id);
    expect(await shopReviewVersion(carza, id, 'parts')).not.toBe(listed);
    const suspended = await reviewShop(carza, id, 'suspend', {
      p_kind: 'parts',
      seen: listed,
      p_message: 'Reported for fake prices.',
    });
    expect(suspended.error).toBeNull();
    expect(await statusOf(id)).toBe('suspended');
  });

  it('only a Carza admin decides, never for a business they belong to, and only about a shop it has', async () => {
    const applicant = await createUser('partsselfapprove');
    const { id } = await createPartsShop(applicant, { status: 'pending' });

    for (const other of [applicant, outsider])
      expect((await reviewShop(other, id, 'approve', { p_kind: 'parts' })).error?.code).toBe(
        '42501',
      );

    const insider = await createCarzaAdmin('partsinsider');
    await addMember(id, insider, 'admin');
    const own = await reviewShop(insider, id, 'approve', { p_kind: 'parts' });
    expect(own.error?.code).toBe('42501');

    // A parts-only business has no service shop to decide about, and there is no third kind.
    const service = await reviewShop(carza, id, 'approve', { p_kind: 'service' });
    expect(service.error?.code).toBe('22023');
    const unknown = await reviewShop(carza, id, 'approve', { p_kind: 'tyres', seen: '' });
    expect(unknown.error?.code).toBe('22023');
    expect(await statusOf(id)).toBe('pending');
  });

  it('says why when asking for more, declining or suspending; and takes the steps a review has', async () => {
    const applicant = await createUser('partssteps');
    const { id } = await createPartsShop(applicant, { status: 'pending' });
    const { slug } = await shopRow(id);
    const step = (action: string, p_message?: string) =>
      reviewShop(carza, id, action, { p_kind: 'parts', p_message });

    for (const action of ['request_info', 'decline'])
      expect((await step(action)).error?.code, action).toBe('22023');
    expect(await statusOf(id)).toBe('pending');

    expect((await step('decline', 'Not a parts business.')).data).toBe('rejected');
    expect((await step('reopen')).data).toBe('pending');
    expect((await step('approve')).data).toBe('verified');

    // Listed, with a price the public sees.
    const part = freshPart(id);
    const website = (await shopRow(id)).website!;
    await addOffer(applicant.client, id, part, `${website}/x`);
    const publicly = async () => ({
      page: (await sees(anon(), id, slug)).bySlug,
      prices: (await offersSeen(anon(), id, [part])).length,
    });
    expect(await publicly()).toEqual({ page: 1, prices: 1 });

    expect((await step('suspend')).error?.code).toBe('22023');
    expect(await statusOf(id)).toBe('verified');
    expect((await step('suspend', 'Complaints under review.')).data).toBe('suspended');
    expect(await publicly()).toEqual({ page: 0, prices: 0 });
    expect((await step('reinstate')).data).toBe('verified');
    expect(await publicly()).toEqual({ page: 1, prices: 1 });
  });

  it('reinstates only a shop it once approved', async () => {
    const applicant = await createUser('partsneverapproved');
    // Suspended without ever having been approved, as when an applicant's account is deleted.
    const { id } = await createPartsShop(applicant, { status: 'suspended' });
    const never = await reviewShop(carza, id, 'reinstate', { p_kind: 'parts' });
    expect(never.error?.code).toBe('P0001');
    expect(never.error?.message).toMatch(/never approved/);
    expect(await statusOf(id)).toBe('suspended');
  });
});

describe('the rest of the business', () => {
  const invite = (as: TestUser, business: string) =>
    as.client.rpc('create_dealership_invitation', {
      p_dealership_id: business,
      p_email: `hire-${randomUUID().slice(0, 8)}@rls.test`,
      p_role: 'staff',
    });
  const editDetails = (as: TestUser, business: string, phone: string) =>
    as.client.from('dealerships').update({ phone }).eq('id', business).select('phone');

  it('an approved parts business runs its team and its own details; one still waiting does not', async () => {
    const sent = await invite(owner, shop.id);
    expect(sent.error).toBeNull();
    expect(sent.data).toMatch(/^[0-9a-f]{64}$/);
    expect((await editDetails(owner, shop.id, '(212) 555-0101')).data).toEqual([
      { phone: '(212) 555-0101' },
    ]);

    const before = await admin.from('dealerships').select('phone').eq('id', pending.id).single();
    expect((await invite(pendingOwner, pending.id)).error?.code).toBe('42501');
    expect((await editDetails(pendingOwner, pending.id, '(212) 555-0103')).data ?? []).toEqual([]);
    expect(
      (await admin.from('dealerships').select('phone').eq('id', pending.id).single()).data,
    ).toEqual(before.data);
  });

  describe('its website', () => {
    const setWebsite = (as: TestUser, business: string, website: string) =>
      as.client.from('dealerships').update({ website }).eq('id', business).select('website');

    it('is stored only if it reads one way: a plain host, printable ASCII and no backslash', async () => {
      const boss = await createUser('partsplainsite');
      const own = await createPartsShop(boss);
      const host = hostOf(own.website);
      const before = await admin.from('dealerships').select('website').eq('id', own.id).single();
      for (const website of [
        `https://evil.example\\@${host}`,
        `https://${host}/a\\b`,
        `https://${host}/a\nb`,
        `https://${host}/a b`,
        `https://${host}/bremsbel\u00e4ge`,
        `https://${host}:8443`,
        `https://user@${host}`,
        'https://203.0.113.7',
      ])
        expect((await setWebsite(boss, own.id, website)).error?.code, website).toBe('23514');
      expect(
        (await admin.from('dealerships').select('website').eq('id', own.id).single()).data,
      ).toEqual(before.data);
    });

    it('a normal change is stored, and the shop page shows no website until Carza reviews it', async () => {
      const boss = await createUser('partsplainmove');
      const own = await createPartsShop(boss);
      const next = `https://www.moved-${randomUUID().slice(0, 6)}.example/shop`;
      const moved = await setWebsite(boss, own.id, next);
      expect(moved.error).toBeNull();
      expect(moved.data).toEqual([{ website: next }]);
      const page = await boss.client
        .from('parts_shops')
        .select('website')
        .eq('dealership_id', own.id)
        .single();
      expect(page.data).toEqual({ website: null });
    });
  });

  describe('a parts shop opens nothing of the other kinds', () => {
    /** Gives a business a website of its own, as the database owner (so a link on it passes that test). */
    const giveWebsite = async (business: string) => {
      const website = `https://other-${randomUUID().slice(0, 6)}.example`;
      const { error } = await admin.from('dealerships').update({ website }).eq('id', business);
      if (error) throw error;
      return website;
    };

    it('the owner of an approved parts-only business has no Dealer Tools and no service listing', async () => {
      // No Dealer Tools: not a car, not even a draft, and none of a dealership's numbers.
      await expect(
        createListing(owner, { dealershipId: shop.id, status: 'draft' }),
      ).rejects.toMatchObject({ code: '42501' });
      const views = await owner.client.rpc('dealer_listing_views', { p_dealership_id: shop.id });
      expect(views.error?.code).toBe('P0002');

      // No service listing to edit, and no service inbox for a member to write to.
      const listingEdit = await owner.client
        .from('service_shops')
        .update({ description: 'We fit brakes too.' })
        .eq('dealership_id', shop.id)
        .select('dealership_id');
      expect(listingEdit.data ?? []).toEqual([]);
      const asked = await outsider.client.rpc('start_service_conversation', {
        p_dealership_id: shop.id,
        p_body: 'Do you fit these pads?',
      });
      expect(asked.error?.code).toBe('P0002');
      // Read past RLS: nothing of either kind was made for it.
      const [cars, listings] = await Promise.all([
        admin.from('vehicles').select('id').eq('owner_dealership_id', shop.id),
        admin.from('service_shops').select('dealership_id').eq('dealership_id', shop.id),
      ]);
      expect(cars.data).toEqual([]);
      expect(listings.data).toEqual([]);
    });

    it('a dealership’s owner prices nothing and edits nothing of a parts shop he is not in, nor for his own dealership', async () => {
      const boss = await createUser('partsdealerowner');
      const dealer = await createDealership(boss);
      const dealerSite = await giveWebsite(dealer);
      const [part, own] = [freshPart(shop.id), freshPart(dealer)];
      const before = await shopRow(shop.id);

      expect((await addOffer(boss.client, shop.id, part, linkOn(shop))).error?.code).toBe('42501');
      const edited = await boss.client
        .from('parts_shops')
        .update({ description: 'Edited by a dealer.' })
        .eq('dealership_id', shop.id)
        .select('dealership_id');
      expect(edited.data ?? []).toEqual([]);
      // A dealership without a parts shop of its own has no prices to set.
      expect((await addOffer(boss.client, dealer, own, `${dealerSite}/x`)).error?.code).toBe(
        '42501',
      );

      expect(await offersStored(shop.id, [part])).toEqual([]);
      expect(await offersStored(dealer, [own])).toEqual([]);
      expect(await shopRow(shop.id)).toEqual(before);
    });

    it('a service-only business sets no prices, its own or a parts shop’s', async () => {
      const boss = await createUser('partsserviceowner');
      const service = await createServiceShop(boss);
      const serviceSite = await giveWebsite(service);
      const [part, own] = [freshPart(shop.id), freshPart(service)];

      expect((await addOffer(boss.client, shop.id, part, linkOn(shop))).error?.code).toBe('42501');
      expect((await addOffer(boss.client, service, own, `${serviceSite}/x`)).error?.code).toBe(
        '42501',
      );
      expect(await offersStored(shop.id, [part])).toEqual([]);
      expect(await offersStored(service, [own])).toEqual([]);
    });
  });

  describe('reporting a shop', () => {
    const report = (as: TestUser, id: string) =>
      as.client.from('reports').insert({
        target_type: 'parts_shop',
        target_id: id,
        reason: 'misleading',
        details: 'The prices are not what the site charges.',
      });

    // A report outlives its reporter's account, so these are removed by hand.
    afterAll(async () => {
      await admin
        .from('reports')
        .delete()
        .eq('target_type', 'parts_shop')
        .in('target_id', [shop.id, pending.id, ...reported]);
    });
    /** Shops reported by the tests below, besides `shop`. */
    const reported: string[] = [];

    /** What `reporter` reads back of its own report of this shop (reporters see their own reports). */
    const snapshotOf = async (reporter: TestUser, id: string) => {
      const { data, error } = await reporter.client
        .from('reports')
        .select('target_snapshot')
        .eq('target_type', 'parts_shop')
        .eq('target_id', id)
        .single();
      if (error) throw error;
      return data.target_snapshot;
    };

    it('the report keeps the shop’s prices and links as they were', async () => {
      const boss = await createUser('partsreported');
      const reporter = await createUser('partsreporter');
      const listed = await createPartsShop(boss);
      reported.push(listed.id);
      const parts = [freshPart(listed.id), freshPart(listed.id)].sort((a, b) => a - b);
      await addOffer(boss.client, listed.id, parts[1]!, linkOn(listed, 'rotor'), 24_900);
      await addOffer(boss.client, listed.id, parts[0]!, linkOn(listed, 'pads'), 8_950);

      expect((await report(reporter, listed.id)).error).toBeNull();
      // The shop changes its price the moment after: the report still says what it was.
      await boss.client
        .from('part_offers')
        .update({ price_cents: 1 })
        .eq('dealership_id', listed.id);
      expect(await snapshotOf(reporter, listed.id)).toMatchObject({
        offers: [
          { part_id: parts[0], price_cents: 8_950, url: linkOn(listed, 'pads') },
          { part_id: parts[1], price_cents: 24_900, url: linkOn(listed, 'rotor') },
        ],
      });
    });

    it('the report keeps only what the public could see: no link Carza has not reviewed', async () => {
      const boss = await createUser('partsreportedsly');
      const reporter = await createUser('partsreportersly');
      const listed = await createPartsShop(boss);
      reported.push(listed.id);
      const part = freshPart(listed.id);
      await addOffer(boss.client, listed.id, part, linkOn(listed, 'pads'), 8_950);
      // The shop moves to a website Carza has not looked at, and points its price there. Members stop
      // seeing the price; a member who reports the shop must not be handed the link either (a reporter
      // reads their own report back).
      const elsewhere = `https://unreviewed-${randomUUID().slice(0, 6)}.example`;
      const moved = await boss.client
        .from('dealerships')
        .update({ website: elsewhere })
        .eq('id', listed.id)
        .select('id');
      expect(moved.data).toHaveLength(1);
      const repointed = await boss.client
        .from('part_offers')
        .update({ url: `${elsewhere}/not-reviewed` })
        .eq('dealership_id', listed.id)
        .eq('part_id', part)
        .select('id');
      expect(repointed.data).toHaveLength(1);

      expect((await report(reporter, listed.id)).error).toBeNull();
      const snapshot = await snapshotOf(reporter, listed.id);
      expect(snapshot).toMatchObject({ offers: [], website: null });
      expect(JSON.stringify(snapshot)).not.toContain('unreviewed-');
    });

    it('the report of a shop with no prices keeps an empty list', async () => {
      const boss = await createUser('partsreportedbare');
      const reporter = await createUser('partsreporterbare');
      const bare = await createPartsShop(boss);
      reported.push(bare.id);
      expect((await report(reporter, bare.id)).error).toBeNull();
      expect(await snapshotOf(reporter, bare.id)).toMatchObject({ offers: [] });
    });

    it('a member reports a listed shop, and the report keeps what its page said', async () => {
      const { name, slug } = await shopRow(shop.id);
      expect((await report(outsider, shop.id)).error).toBeNull();
      const { data } = await outsider.client
        .from('reports')
        .select('target_snapshot, status')
        .eq('target_type', 'parts_shop')
        .eq('target_id', shop.id)
        .single();
      expect(data?.status).toBe('open');
      expect(data?.target_snapshot).toMatchObject({ name, slug, city: 'New York' });
    });

    it('not a shop that is still waiting, and not one’s own', async () => {
      expect((await report(outsider, pending.id)).error?.code).toBe('42501');
      for (const member of [owner, staff])
        expect((await report(member, shop.id)).error?.code).toBe('42501');
      // Nothing was filed by any of them.
      const filed = await admin
        .from('reports')
        .select('reporter_id')
        .eq('target_type', 'parts_shop')
        .in('target_id', [shop.id, pending.id])
        .in('reporter_id', [owner.id, staff.id]);
      expect(filed.data).toEqual([]);
      const onPending = await admin
        .from('reports')
        .select('id')
        .eq('target_type', 'parts_shop')
        .eq('target_id', pending.id);
      expect(onPending.data).toEqual([]);
    });
  });

  it('every price added, changed and removed is on the record for the whole team, and no one else', async () => {
    const part = freshPart(shop.id);
    const { data: made } = await addOffer(owner.client, shop.id, part, linkOn(shop));
    await staff.client.from('part_offers').update({ price_cents: 7_000 }).eq('id', made!.id);
    await owner.client.from('part_offers').delete().eq('id', made!.id);

    const record = async (as: Client) =>
      (
        await as
          .from('dealership_audit_log')
          .select('action')
          .eq('dealership_id', shop.id)
          .eq('entity_type', 'part_offer')
          .eq('entity_id', made!.id)
          .order('id')
      ).data ?? [];
    const expected = [
      { action: 'part_offer.added' },
      { action: 'part_offer.updated' },
      { action: 'part_offer.removed' },
    ];
    for (const member of [owner, shopAdmin, staff])
      expect(await record(member.client)).toEqual(expected);
    for (const other of [outsider.client, rivalOwner.client, anon()])
      expect(await record(other)).toEqual([]);
  });

  it('when its last owner’s account is deleted, its parts shop is suspended', async () => {
    const leaving = await createUser('partsorphan');
    const { id } = await createPartsShop(leaving);
    const { slug } = await shopRow(id);
    expect(await sees(anon(), id, slug)).toEqual({ byId: 1, bySlug: 1 });

    expect((await admin.auth.admin.deleteUser(leaving.id)).error).toBeNull();
    // Read past RLS: the business has nobody left who could read it.
    expect(await statusOf(id)).toBe('suspended');
    expect(await sees(anon(), id, slug)).toEqual({ byId: 0, bySlug: 0 });
  });
});
