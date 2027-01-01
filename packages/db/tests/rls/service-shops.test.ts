import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVICE_CATEGORIES, type ServiceCategorySlug } from '@carza/shared';
import type { Database } from '../../src/database.types';
import {
  addMember,
  addServiceShop,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createServiceShop,
  createUnconfirmedUser,
  createUser,
  deleteAfterwards,
  reviewShop,
  serviceApplication,
  setServiceShop,
  shopReviewVersion,
  type TestUser,
} from './helpers';

// Service shops: a business can run a shop next to, or instead of, selling cars. Its listing is public
// only while Carza approves of it and its owner has not paused it; what it told Carza stays between its
// owner and Carza; only Carza decides; and a business that only runs a shop is never a dealership.
//
// Every shop made here is listed under Auto Body, and in New York unless a test says otherwise.

type Client = TestUser['client'];
type SearchArgs = Database['public']['Functions']['search_service_shops']['Args'];

let carza: TestUser;
let outsider: TestUser;
/** `shop`: approved and listed, with an owner, an admin and a member of staff. */
let owner: TestUser;
let shopAdmin: TestUser;
let staff: TestUser;
let shop: string;
/** `rival`: another approved shop. */
let rivalOwner: TestUser;
let rival: string;
/** `pending`: has applied and waits for Carza. */
let pendingOwner: TestUser;
let pendingHire: TestUser;
let pending: string;
/** `dealer`: an approved dealership that runs no shop. */
let dealerOwner: TestUser;
let dealer: string;

beforeAll(async () => {
  [carza, outsider, owner, shopAdmin, staff, rivalOwner, pendingOwner, pendingHire, dealerOwner] =
    await Promise.all([
      createCarzaAdmin('shopcarza'),
      createUser('shopoutsider'),
      createUser('shopowner'),
      createUser('shopadmin'),
      createUser('shopstaff'),
      createUser('shoprival'),
      createUser('shoppending'),
      createUser('shoppendinghire'),
      createUser('shopdealer'),
    ]);
  [shop, rival, pending, dealer] = await Promise.all([
    createServiceShop(owner),
    createServiceShop(rivalOwner),
    createServiceShop(pendingOwner, { status: 'pending' }),
    createDealership(dealerOwner),
  ]);
  await Promise.all([
    addMember(shop, shopAdmin, 'admin'),
    addMember(shop, staff, 'staff'),
    addMember(pending, pendingHire, 'staff'),
  ]);
});
afterAll(cleanup);

/** Every state in which a listing is not public. */
const UNLISTED = [
  ['pending', false],
  ['needs_info', false],
  ['rejected', false],
  ['suspended', false],
  ['verified', true],
] as const;

/** The listing as the database holds it (read past RLS, for arranging and for checking what was written). */
const listing = async (id: string) => {
  const { data, error } = await admin
    .from('service_shops')
    .select('*')
    .eq('dealership_id', id)
    .single();
  if (error) throw error;
  return data;
};

const statusOf = async (id: string) => (await listing(id)).status;

/** How many rows `as` gets when reading a listing by its business's id, and by its slug. */
const sees = async (as: Client, id: string, slug: string) => ({
  byId:
    (await as.from('service_shops').select('dealership_id').eq('dealership_id', id)).data?.length ??
    0,
  bySlug:
    (await as.from('service_shops').select('dealership_id').eq('slug', slug)).data?.length ?? 0,
});

/** The middle of a ZIP code in our own table: where a shop with that ZIP code is placed. */
const middleOf = async (zip: string) => {
  const { data, error } = await anon()
    .from('postal_codes')
    .select('lat, lng')
    .eq('code', zip)
    .single();
  if (error) throw error;
  return { p_lat: data.lat, p_lng: data.lng };
};

/** Every Auto Body shop a search returns to `as`, all pages of it (a page holds 48 at most). */
const search = async (as: Client, args: SearchArgs = {}) => {
  const rows = [];
  for (let offset = 0; ; offset += 48) {
    const { data, error } = await as.rpc('search_service_shops', {
      p_category: 'auto-body',
      ...args,
      p_limit: 48,
      p_offset: offset,
    });
    if (error) throw error;
    rows.push(...data);
    if (data.length < 48) return rows;
  }
};

/** Shops made as the database owner: no accounts needed, so there can be many. Delete them afterwards. */
async function listShops(
  shops: {
    id: string;
    name: string;
    postal_code: string;
    categories: ServiceCategorySlug[];
    description?: string;
    status?: 'pending' | 'verified';
    paused?: boolean;
  }[],
) {
  // Whatever is sent, the database takes a place from its ZIP code and a listing's slug from the business.
  const place = { city: '-', region: '-', location: 'SRID=4326;POINT(0 0)' };
  const businesses = await admin.from('dealerships').insert(
    shops.map(({ id, name, postal_code }) => ({
      ...place,
      id,
      slug: `zz-test-${id}`,
      name,
      address_line1: '1 Main St',
      postal_code,
      timezone: 'America/Chicago',
      verification_status: null,
    })),
  );
  if (businesses.error) throw businesses.error;
  const listings = await admin.from('service_shops').insert(
    shops.map(({ id, status = 'verified', paused = false, ...shop }) => ({
      ...place,
      ...shop,
      status,
      paused,
      dealership_id: id,
      slug: 'from-the-business',
      timezone: 'America/Chicago',
    })),
  );
  if (listings.error) throw listings.error;
}

const role = async (user: TestUser, business: string) =>
  (
    await admin
      .from('dealership_members')
      .select('role')
      .eq('dealership_id', business)
      .eq('user_id', user.id)
      .maybeSingle()
  ).data?.role ?? null;

describe('a listing', () => {
  it('is public once Carza has approved it: anyone reads it, by id and by slug', async () => {
    const { slug } = await listing(shop);
    for (const reader of [anon(), outsider.client, rivalOwner.client, staff.client, carza.client])
      expect(await sees(reader, shop, slug)).toEqual({ byId: 1, bySlug: 1 });
  });

  it('is seen by its own team and Carza only while it waits, is sent back, declined, suspended or paused', async () => {
    const applicant = await createUser('shopstates');
    const hire = await createUser('shopstateshire');
    const id = await createServiceShop(applicant, { status: 'pending' });
    await addMember(id, hire, 'staff');
    const { slug } = await listing(id);

    for (const [status, paused] of UNLISTED) {
      await setServiceShop(id, status, paused);
      const state = paused ? 'paused' : status;
      for (const stranger of [anon(), outsider.client, rivalOwner.client, dealerOwner.client])
        expect(await sees(stranger, id, slug), state).toEqual({ byId: 0, bySlug: 0 });
      for (const insider of [applicant.client, hire.client, carza.client])
        expect(await sees(insider, id, slug), state).toEqual({ byId: 1, bySlug: 1 });
    }
  });
});

describe('finding a shop', () => {
  it('never returns one that is not listed, even to its own team or to Carza', async () => {
    const applicant = await createUser('shophidden');
    const id = await createServiceShop(applicant, { status: 'pending' });
    const here = await middleOf('10001');
    const finds = async (as: Client) =>
      [...(await search(as, { ...here, p_radius_miles: 1 })), ...(await search(as))].some(
        (r) => r.dealership_id === id,
      );
    const searchers = [anon(), outsider.client, applicant.client, carza.client];

    for (const [status, paused] of UNLISTED) {
      await setServiceShop(id, status, paused);
      for (const as of searchers) expect(await finds(as), paused ? 'paused' : status).toBe(false);
    }
    // Listed, it is there for all of them: the searches above could have found it.
    await setServiceShop(id, 'verified');
    for (const as of searchers) expect(await finds(as)).toBe(true);
  });

  it('lists a shop under each of its services, and under no other', async () => {
    const applicant = await createUser('shopservices');
    const id = await createServiceShop(applicant, {
      application: { p_categories: ['towing', 'auto-body'] },
    });
    const here = await middleOf('10001');
    const under = async (p_category: SearchArgs['p_category']) =>
      (await search(anon(), { ...here, p_radius_miles: 1, p_category })).some(
        (r) => r.dealership_id === id,
      );

    expect(await under('auto-body')).toBe(true);
    expect(await under('towing')).toBe(true);
    for (const other of ['mechanics', 'detailing', 'tires-wheels', 'tint-wraps'] as const)
      expect(await under(other), other).toBe(false);
    // With no service asked for, it is there.
    expect(await under(undefined)).toBe(true);
  });

  it('with a point: only the shops within the radius, nearest first, each with its distance', async () => {
    const owners = await Promise.all(
      ['shopdowntown', 'shopsouth', 'shopfarsouth'].map((label) => createUser(label)),
    );
    // Three ZIP codes in Austin: downtown, 2.3 miles south of it, and 5.5 miles south of it.
    const [downtown, south, farSouth] = (await Promise.all(
      ['78701', '78704', '78745'].map((zip, n) =>
        createServiceShop(owners[n]!, { application: { p_postal_code: zip } }),
      ),
    )) as [string, string, string];
    const ours = [downtown, south, farSouth, shop, rival];
    const within = async (zip: string, miles: number) =>
      (await search(anon(), { ...(await middleOf(zip)), p_radius_miles: miles })).filter((r) =>
        ours.includes(r.dealership_id),
      );

    const wide = await within('78701', 25);
    expect(wide.map((r) => r.dealership_id)).toEqual([downtown, south, farSouth]);
    // Meters, from the middle of one ZIP code to the middle of the other.
    expect(wide[0]!.distance_m).toBeLessThan(1);
    expect(wide[1]!.distance_m).toBeGreaterThan(3_500);
    expect(wide[1]!.distance_m).toBeLessThan(4_000);
    expect(wide[2]!.distance_m).toBeGreaterThan(8_500);
    expect(wide[2]!.distance_m).toBeLessThan(9_100);

    expect((await within('78701', 4)).map((r) => r.dealership_id)).toEqual([downtown, south]);
    expect((await within('78701', 1)).map((r) => r.dealership_id)).toEqual([downtown]);
    // From New York the same search finds the New York shops, and none of these.
    const fromNewYork = (await within('10001', 25)).map((r) => r.dealership_id);
    expect(fromNewYork.sort()).toEqual([shop, rival].sort());

    await admin.from('dealerships').delete().in('id', [downtown, south, farSouth]);
  });

  it('without a point: every listed shop, by name, with no distance', async () => {
    const tag = randomUUID().slice(0, 6);
    const owners = await Promise.all(
      ['shopcharlie', 'shopalpha', 'shopbravo'].map((label) => createUser(label)),
    );
    // Made out of order, and not all in one place.
    const charlie = await createServiceShop(owners[0]!, {
      application: { p_name: `Test Body Shop ${tag} Charlie` },
    });
    const alpha = await createServiceShop(owners[1]!, {
      application: { p_name: `Test Body Shop ${tag} Alpha`, p_postal_code: '78745' },
    });
    const bravo = await createServiceShop(owners[2]!, {
      application: { p_name: `Test Body Shop ${tag} Bravo` },
    });

    const rows = (await search(anon())).filter((r) =>
      [alpha, bravo, charlie].includes(r.dealership_id),
    );
    expect(rows.map((r) => r.dealership_id)).toEqual([alpha, bravo, charlie]);
    expect(rows.map((r) => r.distance_m)).toEqual([null, null, null]);

    await admin.from('dealerships').delete().eq('id', alpha);
  });

  it('holds absurd page sizes, offsets and radiuses to its own limits', async () => {
    // Forty-nine listed shops in one ZIP code in Los Angeles, where nothing else here is: one more than
    // a page may hold. Made as the database owner (no accounts needed) and deleted before this ends.
    const tag = randomUUID().slice(0, 6);
    const ids: string[] = Array.from({ length: 49 }, () => randomUUID());
    try {
      await listShops(
        ids.map((id, n) => ({
          id,
          name: `Zz Test Clamp ${tag} ${n}`,
          postal_code: '90001',
          categories: ['auto-body'],
        })),
      );

      const here = await middleOf('90001');
      const page = (args: SearchArgs) =>
        anon().rpc('search_service_shops', {
          p_category: 'auto-body',
          ...here,
          p_radius_miles: 1,
          ...args,
        });

      // A page holds 48 at most, however many are asked for...
      const huge = await page({ p_limit: 1_000_000 });
      expect(huge.error).toBeNull();
      expect(huge.data).toHaveLength(48);
      expect(huge.data?.[0]?.total_count).toBeGreaterThanOrEqual(49);
      // ...and one at least, for zero or less.
      for (const p_limit of [0, -5]) {
        const one = await page({ p_limit });
        expect(one.error, `limit ${p_limit}`).toBeNull();
        expect(one.data, `limit ${p_limit}`).toHaveLength(1);
      }
      // A negative offset starts at the beginning.
      const first = await page({ p_limit: 1 });
      const before = await page({ p_limit: 1, p_offset: -10 });
      expect(before.error).toBeNull();
      expect(before.data?.[0]?.dealership_id).toBe(first.data?.[0]?.dealership_id);
      // A radius of zero or less is one mile, not an error: the shops at the point are still found.
      for (const p_radius_miles of [0, -100]) {
        const near = await page({ p_radius_miles, p_limit: 1 });
        expect(near.error, `radius ${p_radius_miles}`).toBeNull();
        expect(near.data, `radius ${p_radius_miles}`).toHaveLength(1);
      }
      // A radius of a million miles is 500: New York, 2,400 miles away, stays out of reach.
      const everywhere = await search(anon(), { ...here, p_radius_miles: 1_000_000 });
      expect(everywhere.filter((r) => ids.includes(r.dealership_id))).toHaveLength(49);
      expect(everywhere.some((r) => r.dealership_id === shop)).toBe(false);
    } finally {
      await admin.from('dealerships').delete().in('id', ids);
    }
  });
});

describe('finding a shop by what is typed', () => {
  // Every shop's name has one made-up word, and every search has it too, so the sample shops and other
  // tests' shops never get in the way.
  const tag = `s${randomUUID().slice(0, 8)}`;
  const shops = {
    repair: {
      name: `Joe’s Brake Barn ${tag}`,
      postal_code: '78701',
      categories: ['mechanics' as const],
      description: 'Hybrids welcome. We love to work late.',
    },
    body: { name: `Café Racer ${tag}`, postal_code: '10001', categories: ['auto-body' as const] },
    detail: {
      name: `AutoWorks ${tag}`,
      postal_code: '78704',
      categories: ['detailing' as const, 'tint-wraps' as const],
      description: 'Mobile detailing: we come to you.',
    },
    tires: { name: `Tread ${tag}`, postal_code: '78745', categories: ['tires-wheels' as const] },
    tow: { name: `Hook Up ${tag}`, postal_code: '10001', categories: ['towing' as const] },
    waiting: {
      name: `Waiting Tint ${tag}`,
      postal_code: '78701',
      categories: ['tint-wraps' as const],
      status: 'pending' as const,
    },
    paused: {
      name: `Paused Tint ${tag}`,
      postal_code: '78701',
      categories: ['tint-wraps' as const],
      paused: true,
    },
  };
  type Name = keyof typeof shops;
  const names = Object.keys(shops) as Name[];
  const ids = Object.fromEntries(names.map((name) => [name, randomUUID()])) as Record<Name, string>;

  beforeAll(() => listShops(names.map((name) => ({ id: ids[name], ...shops[name] }))));
  afterAll(async () => {
    await admin.from('dealerships').delete().in('id', Object.values(ids));
  });

  /** Which of these shops a typed search finds, in the order above. The made-up word goes last. */
  const found = async (typed: string, args: SearchArgs = {}, as: Client = anon()) => {
    const { data, error } = await as.rpc('search_service_shops', {
      p_limit: 48,
      ...args,
      p_q: `${typed} ${tag}`,
    });
    if (error) throw error;
    return names.filter((name) => data.some((row) => row.dealership_id === ids[name]));
  };

  it('by a service, in the words people use, whether or not the shop wrote them', async () => {
    expect(await found('oil change')).toEqual(['repair']);
    expect(await found('brakes')).toEqual(['repair']);
    expect(await found('dent repair')).toEqual(['body']);
    expect(await found('car wash')).toEqual(['detail']);
    expect(await found('carwash')).toEqual(['detail']);
    expect(await found('Window tinting')).toEqual(['detail']);
    expect(await found('PPF')).toEqual(['detail']);
    expect(await found('wheel alignment')).toEqual(['tires']);
    expect(await found('flat tire')).toEqual(['tires', 'tow']);
    expect(await found('tow truck')).toEqual(['tow']);
    expect(await found('jumpstart')).toEqual(['tow']);
    expect(await found('new brake pads')).toEqual(['repair']);
    expect(await found('24/7 towing')).toEqual(['tow']);
    expect(await found('a body shop')).toEqual(['body']);
    // Not the "ac" of "accidents", nor an "a" and a "c".
    for (const typed of ['A/C', 'a.c. repair', 'AC'])
      expect(await found(typed), typed).toEqual(['repair']);
  });

  it.each(SERVICE_CATEGORIES)('$title: by its own name and its own line', async (service) => {
    const under = names.filter(
      (name) =>
        !['waiting', 'paused'].includes(name) &&
        (shops[name].categories as ServiceCategorySlug[]).includes(service.slug),
    );
    expect(under).not.toEqual([]);
    expect(await found(service.title)).toEqual(expect.arrayContaining(under));
    expect(await found(service.subtitle)).toEqual(expect.arrayContaining(under));
  });

  it('by its name, however it is spelled: spaces, capitals, accents and apostrophes', async () => {
    expect(await found('joes brake barn')).toEqual(['repair']);
    expect(await found("JOE'S")).toEqual(['repair']);
    expect(await found('brakebarn')).toEqual(['repair']);
    expect(await found('auto works')).toEqual(['detail']);
    expect(await found('autoworks')).toEqual(['detail']);
    expect(await found('cafe racer')).toEqual(['body']);
    expect(await found('CAFÉ')).toEqual(['body']);
  });

  it('by what it says about itself and where it is', async () => {
    expect(await found('hybrid')).toEqual(['repair']);
    expect(await found('mobile detailing austin')).toEqual(['detail']);
    expect(await found('austin')).toEqual(['repair', 'detail', 'tires']);
    expect(await found('78745')).toEqual(['tires']);
    expect(await found('detailing texas')).toEqual(['detail']);
    expect(await found('detailing new york')).toEqual([]);
  });

  it('every word counts, from its start; words that go with any service narrow nothing', async () => {
    expect(await found('brake zzzz')).toEqual([]);
    // The middle of a word is not a match, and neither is "to w" in "We love to work late".
    expect(await found('ybrid')).toEqual([]);
    expect(await found('tow late')).toEqual([]);
    expect(await found('best brake shop near me')).toEqual(['repair']);
    expect(await found('the shop for my car')).toEqual([
      'repair',
      'body',
      'detail',
      'tires',
      'tow',
    ]);
  });

  it('works together with the service, the distance and the page', async () => {
    expect(await found('repair')).toEqual(['repair', 'body', 'tires']);
    expect(await found('repair', { p_category: 'auto-body' })).toEqual(['body']);
    const austin = { ...(await middleOf('78701')), p_radius_miles: 4 };
    expect(await found('repair', austin)).toEqual(['repair']);
    const one = await anon().rpc('search_service_shops', { p_q: `repair ${tag}`, p_limit: 1 });
    expect(one.data).toHaveLength(1);
    expect(one.data?.[0]?.total_count).toBe(3);
  });

  it('never one that is not listed, whoever asks and however exactly', async () => {
    for (const as of [anon(), outsider.client, carza.client])
      for (const typed of ['Waiting Tint', 'Paused Tint', 'tint'])
        expect(await found(typed, {}, as), typed).toEqual(typed === 'tint' ? ['detail'] : []);
  });

  it('reads the first ten words; blank text is no search, and text it can’t read finds nothing', async () => {
    // Ten words that match with the made-up one, then one that doesn't: it is not read.
    expect(await found(`${tag} ${'tread '.repeat(9)}zzzz`)).toEqual(['tires']);
    expect(await found(`${tag} ${'tread '.repeat(8)}zzzz`)).toEqual([]);

    const count = async (p_q?: string) => {
      const { data, error } = await anon().rpc('search_service_shops', { p_limit: 1, p_q });
      if (error) throw error;
      return data[0]?.total_count ?? 0;
    };
    expect(await count(' ')).toBeGreaterThanOrEqual(5);
    // What means something to LIKE or to a regular expression is only punctuation here.
    for (const typed of ['!!!', '%', '.*', '(', '\\', 'шины'])
      expect(await count(typed), typed).toBe(0);
    expect(await found('.*')).toEqual(['repair', 'body', 'detail', 'tires', 'tow']);
  });
});

describe('editing a listing', () => {
  it('cannot be inserted or deleted directly, by anyone', async () => {
    // A dealership has no shop: its owner tries to list one without asking Carza.
    const selfMade = {
      dealership_id: dealer,
      name: 'Self Made Service',
      slug: 'self-made-service',
      categories: ['auto-body' as const],
      timezone: 'America/Chicago',
      postal_code: '78701',
      city: 'Austin',
      region: 'TX',
      location: 'SRID=4326;POINT(-97.74 30.27)',
      status: 'verified' as const,
    };
    for (const writer of [dealerOwner.client, owner.client, carza.client, anon()])
      expect((await writer.from('service_shops').insert(selfMade)).error?.code).toBe('42501');
    expect(
      (await admin.from('service_shops').select('dealership_id').eq('dealership_id', dealer)).data,
    ).toEqual([]);

    for (const writer of [owner.client, shopAdmin.client, carza.client, anon()])
      expect(
        (await writer.from('service_shops').delete().eq('dealership_id', shop)).error?.code,
      ).toBe('42501');
    expect(await statusOf(shop)).toBe('verified');
  });

  it('its owner and admins change what is theirs to change', async () => {
    const hours = { mon: { open: '08:00', close: '17:00' }, sun: null };
    const mine =
      'description, categories, phone, address_line1, address_line2, opening_hours, timezone';
    const byOwner = await owner.client
      .from('service_shops')
      .update({
        description: 'Collision repair and paint.',
        // Sent out of order and with a repeat: kept in the catalog's order, once each.
        categories: ['towing', 'auto-body', 'towing'],
        phone: '(212) 555-0111',
        address_line1: '10 W 31st St',
        address_line2: 'Bay 2',
        opening_hours: hours,
        timezone: 'America/Chicago',
      })
      .eq('dealership_id', shop)
      .select(mine);
    expect(byOwner.error).toBeNull();
    expect(byOwner.data).toEqual([
      {
        description: 'Collision repair and paint.',
        categories: ['auto-body', 'towing'],
        phone: '(212) 555-0111',
        address_line1: '10 W 31st St',
        address_line2: 'Bay 2',
        opening_hours: hours,
        timezone: 'America/Chicago',
      },
    ]);

    const byAdmin = await shopAdmin.client
      .from('service_shops')
      .update({
        description: 'Collision repair, paint and dent removal.',
        categories: ['auto-body'],
      })
      .eq('dealership_id', shop)
      .select('description, categories');
    expect(byAdmin.data).toEqual([
      { description: 'Collision repair, paint and dent removal.', categories: ['auto-body'] },
    ]);

    // Changes to the listing are on the record for its owner and admins, not for staff.
    const record = async (as: TestUser) =>
      (
        await as.client
          .from('dealership_audit_log')
          .select('action')
          .eq('dealership_id', shop)
          .eq('entity_type', 'service_shop')
      ).data ?? [];
    expect((await record(shopAdmin)).length).toBeGreaterThanOrEqual(2);
    expect(await record(staff)).toEqual([]);
  });

  it('nothing else about it can be written: its name, slug, standing, place, logo, cover or website', async () => {
    const before = await listing(shop);
    const notTheirs = {
      name: 'Carza Official Service',
      slug: 'carza-official-service',
      status: 'pending',
      city: 'Beverly Hills',
      region: 'CA',
      location: 'SRID=4326;POINT(-118.4 34.07)',
      logo_path: `${shop}/logo.png`,
      cover_path: `${shop}/cover.png`,
      website: 'https://elsewhere.example',
      dealership_id: rival,
    };
    for (const [column, value] of Object.entries(notTheirs)) {
      // `never`: the types allow these columns; the database is what refuses them.
      const attempt = await owner.client
        .from('service_shops')
        .update({ [column]: value } as never)
        .eq('dealership_id', shop);
      expect(attempt.error?.code, column).toBe('42501');
    }
    // Not next to a column that is theirs, either.
    const mixed = await owner.client
      .from('service_shops')
      .update({ description: 'Now official.', name: 'Carza Official Service' })
      .eq('dealership_id', shop);
    expect(mixed.error?.code).toBe('42501');
    expect(await listing(shop)).toEqual(before);
  });

  it('is not for staff, other businesses or Carza to edit; nor for its owner before approval or after', async () => {
    const edit = (as: TestUser, id: string, values: { description?: string; paused?: boolean }) =>
      as.client
        .from('service_shops')
        .update(values)
        .eq('dealership_id', id)
        .select('dealership_id');

    const before = await listing(shop);
    for (const other of [staff, rivalOwner, dealerOwner, outsider, carza]) {
      expect((await edit(other, shop, { description: 'Edited.' })).data ?? []).toEqual([]);
      // Taking a listing down is an edit like any other.
      expect((await edit(other, shop, { paused: true })).data ?? []).toEqual([]);
    }
    expect(await listing(shop)).toEqual(before);

    // An application is corrected through update_service_application(), never directly.
    expect((await edit(pendingOwner, pending, { description: 'Edited.' })).data ?? []).toEqual([]);
    const former = await createUser('shopformer');
    const lapsed = await createServiceShop(former);
    for (const status of ['needs_info', 'rejected', 'suspended'] as const) {
      await setServiceShop(lapsed, status);
      expect((await edit(former, lapsed, { description: 'Edited.' })).data ?? [], status).toEqual(
        [],
      );
    }
    expect((await listing(lapsed)).description).toBeNull();
    // Approved again, it is theirs to edit again: the refusals above were about its standing.
    await setServiceShop(lapsed, 'verified');
    expect((await edit(former, lapsed, { description: 'Edited.' })).data).toHaveLength(1);
  });

  it('a new ZIP code moves it, from our own table; one we do not know is refused', async () => {
    const mover = await createUser('shopmover');
    const id = await createServiceShop(mover);
    const near = async (zip: string) =>
      (await search(anon(), { ...(await middleOf(zip)), p_radius_miles: 1 })).some(
        (r) => r.dealership_id === id,
      );
    expect(await listing(id)).toMatchObject({
      postal_code: '10001',
      city: 'New York',
      region: 'NY',
    });
    expect([await near('10001'), await near('78745')]).toEqual([true, false]);

    const moved = await mover.client
      .from('service_shops')
      .update({ postal_code: '78745' })
      .eq('dealership_id', id)
      .select('postal_code, city, region');
    expect(moved.data).toEqual([{ postal_code: '78745', city: 'Austin', region: 'TX' }]);
    expect([await near('10001'), await near('78745')]).toEqual([false, true]);

    const unknown = await mover.client
      .from('service_shops')
      .update({ postal_code: '00000' })
      .eq('dealership_id', id);
    expect(unknown.error?.code).toBe('22023');
    expect(await listing(id)).toMatchObject({ postal_code: '78745', city: 'Austin', region: 'TX' });

    // The move is on the record, with the old and the new place.
    const { data: record } = await mover.client
      .from('dealership_audit_log')
      .select('action, entity_type, entity_id, actor_id, data')
      .eq('dealership_id', id)
      .eq('entity_type', 'service_shop');
    expect(record).toEqual([
      {
        action: 'service_shop.updated',
        entity_type: 'service_shop',
        entity_id: id,
        actor_id: mover.id,
        data: {
          old: { postal_code: '10001', city: 'New York', region: 'NY' },
          new: { postal_code: '78745', city: 'Austin', region: 'TX' },
        },
      },
    ]);

    await admin.from('dealerships').delete().eq('id', id);
  });

  it('can be changed thirty times an hour, per shop and not per person, and Carza is never held up by it', async () => {
    const [boss, second] = await Promise.all([createUser('shoplimit'), createUser('shoplimit2')]);
    const id = await createServiceShop(boss);
    await addMember(id, second, 'admin');
    const edit = (as: Client, n: number) =>
      as
        .from('service_shops')
        .update({ description: `Edit number ${n}` })
        .eq('dealership_id', id)
        .select('dealership_id');
    // Thirty changes between the two of them...
    for (let n = 1; n <= 30; n++) {
      const { data, error } = await edit(n % 2 ? boss.client : second.client, n);
      expect(error, `edit ${n}`).toBeNull();
      expect(data, `edit ${n}`).toHaveLength(1);
    }
    // ...and the next is refused, whoever makes it, pausing included.
    for (const person of [boss, second])
      expect((await edit(person.client, 31)).error?.code).toBe('CZ429');
    const pause = await boss.client
      .from('service_shops')
      .update({ paused: true })
      .eq('dealership_id', id);
    expect(pause.error?.code).toBe('CZ429');
    expect((await listing(id)).description).toBe('Edit number 30');
    // Carza's decision doesn't draw on the shop's allowance: it can still take the listing down.
    const suspended = await reviewShop(carza, id, 'suspend', {
      p_message: 'Too many edits to trust.',
    });
    expect(suspended.error).toBeNull();
    expect(await statusOf(id)).toBe('suspended');
  });

  it('pausing takes it out of Services at once, and unpausing puts it back; both are on the record', async () => {
    const pauser = await createUser('shoppauser');
    const id = await createServiceShop(pauser);
    const { slug } = await listing(id);
    const here = await middleOf('10001');
    const publicly = async () => ({
      ...(await sees(anon(), id, slug)),
      found: (await search(outsider.client, { ...here, p_radius_miles: 1 })).some(
        (r) => r.dealership_id === id,
      ),
    });
    const pause = (paused: boolean) =>
      pauser.client
        .from('service_shops')
        .update({ paused })
        .eq('dealership_id', id)
        .select('paused');

    expect(await publicly()).toEqual({ byId: 1, bySlug: 1, found: true });
    expect((await pause(true)).data).toEqual([{ paused: true }]);
    expect(await publicly()).toEqual({ byId: 0, bySlug: 0, found: false });
    // Its own team still has it, and can put it back.
    expect(await sees(pauser.client, id, slug)).toEqual({ byId: 1, bySlug: 1 });
    expect((await pause(false)).data).toEqual([{ paused: false }]);
    expect(await publicly()).toEqual({ byId: 1, bySlug: 1, found: true });

    const { data: record } = await pauser.client
      .from('dealership_audit_log')
      .select('action, entity_type, actor_id')
      .eq('dealership_id', id)
      .eq('entity_type', 'service_shop')
      .order('id');
    expect(record).toEqual([
      { action: 'service_shop.paused', entity_type: 'service_shop', actor_id: pauser.id },
      { action: 'service_shop.resumed', entity_type: 'service_shop', actor_id: pauser.id },
    ]);
  });
});

describe('applying', () => {
  const businessesOf = async (user: TestUser) => ({
    member:
      (await admin.from('dealership_members').select('dealership_id').eq('user_id', user.id))
        .data ?? [],
    made: (await admin.from('dealerships').select('id').eq('created_by', user.id)).data ?? [],
  });

  it('needs an account that is signed in and has confirmed its email', async () => {
    const visitor = await anon().rpc('submit_service_application', serviceApplication());
    expect(visitor.error?.code).toBe('42501');

    const unconfirmed = await createUnconfirmedUser('shopunconfirmed');
    const early = await unconfirmed.client.rpc('submit_service_application', serviceApplication());
    expect(early.error?.code).toBe('42501');
    expect(early.error?.message).toMatch(/Confirm your email/);
    expect(await businessesOf(unconfirmed)).toEqual({ member: [], made: [] });
  });

  it('makes a business that sells no cars, its owner, a waiting listing and an application', async () => {
    const applicant = await createUser('shopapplicant');
    const sent = serviceApplication({
      p_registration_number: ' ny-12345 ',
      p_categories: ['towing', 'auto-body', 'towing'],
      // The listing is somewhere else than the business's own address.
      p_shop_postal_code: '78745',
    });
    const { data: id, error } = await applicant.client.rpc('submit_service_application', sent);
    expect(error).toBeNull();
    deleteAfterwards(id!);

    const business = await admin
      .from('dealerships')
      .select('name, verification_status, postal_code, city, created_by')
      .eq('id', id!)
      .single();
    expect(business.data).toEqual({
      name: sent.p_name,
      // Empty, not 'pending': it has not applied to sell cars.
      verification_status: null,
      postal_code: '10001',
      city: 'New York',
      created_by: applicant.id,
    });
    const team = await admin
      .from('dealership_members')
      .select('user_id, role')
      .eq('dealership_id', id!);
    expect(team.data).toEqual([{ user_id: applicant.id, role: 'owner' }]);
    expect(await listing(id!)).toMatchObject({
      name: sent.p_name,
      status: 'pending',
      paused: false,
      categories: ['auto-body', 'towing'],
      postal_code: '78745',
      city: 'Austin',
      region: 'TX',
    });
    const application = await admin
      .from('shop_applications')
      .select('kind, legal_name, registration_number, approved_at')
      .eq('dealership_id', id!);
    expect(application.data).toEqual([
      {
        kind: 'service',
        legal_name: sent.p_legal_name,
        registration_number: 'NY-12345',
        approved_at: null,
      },
    ]);
  });

  it('takes one open application per owner', async () => {
    const again = await pendingOwner.client.rpc('submit_service_application', serviceApplication());
    expect(again.error?.code).toBe('P0001');
    expect(again.error?.message).toMatch(/already have a service shop application/);
    expect((await businessesOf(pendingOwner)).member).toEqual([{ dealership_id: pending }]);
  });

  it('needs at least one service and ZIP codes we know, and leaves nothing half-made', async () => {
    const applicant = await createUser('shopbadinput');
    for (const bad of [
      { p_categories: [] },
      { p_postal_code: '00000' },
      { p_shop_postal_code: '00000' },
    ]) {
      const { error } = await applicant.client.rpc(
        'submit_service_application',
        serviceApplication(bad),
      );
      expect(error?.code, JSON.stringify(bad)).toBe('22023');
    }
    expect(await businessesOf(applicant)).toEqual({ member: [], made: [] });
  });

  it('stops at three applications a day', async () => {
    const serial = await createUser('shopserial');
    for (let n = 1; n <= 3; n++) {
      const { data: id, error } = await serial.client.rpc(
        'submit_service_application',
        serviceApplication(),
      );
      expect(error, `application ${n}`).toBeNull();
      deleteAfterwards(id!);
      // Declined, so that the next is not refused for being a second open application.
      await setServiceShop(id!, 'rejected');
    }
    const fourth = await serial.client.rpc('submit_service_application', serviceApplication());
    expect(fourth.error?.code).toBe('CZ429');
  });

  it('is read by the business’s owner and Carza only, and never says who reviewed it', async () => {
    const read = (as: Client) =>
      as.from('shop_applications').select('dealership_id, legal_name').eq('dealership_id', shop);
    for (const reader of [owner, carza]) expect((await read(reader.client)).data).toHaveLength(1);
    // Not the rest of the team, whatever their role.
    for (const other of [shopAdmin, staff, rivalOwner, dealerOwner, outsider])
      expect((await read(other.client)).data).toEqual([]);
    const visitor = await read(anon());
    expect(visitor.data).toBeNull();
    expect(visitor.error?.code).toBe('42501');

    for (const reader of [owner, carza]) {
      const who = await reader.client
        .from('shop_applications')
        .select('reviewed_by')
        .eq('dealership_id', shop);
      expect(who.error?.code).toBe('42501');
    }
  });

  it('cannot be written around the functions', async () => {
    const insert = await dealerOwner.client.from('shop_applications').insert({
      dealership_id: dealer,
      kind: 'service',
      legal_name: 'X LLC',
      registration_state: 'TX',
      representative_name: 'X Y',
      representative_title: 'Owner',
    });
    expect(insert.error?.code).toBe('42501');
    for (const writer of [pendingOwner, carza]) {
      const update = await writer.client
        .from('shop_applications')
        .update({ approved_at: new Date().toISOString() })
        .eq('dealership_id', pending);
      expect(update.error?.code).toBe('42501');
      const remove = await writer.client
        .from('shop_applications')
        .delete()
        .eq('dealership_id', pending);
      expect(remove.error?.code).toBe('42501');
    }
    const { data } = await admin
      .from('shop_applications')
      .select('approved_at')
      .eq('dealership_id', pending);
    expect(data).toEqual([{ approved_at: null }]);
  });

  it('a business that only runs a shop is not a dealership, before or after its shop is approved', async () => {
    for (const [id, itsOwner] of [
      [pending, pendingOwner],
      [shop, owner],
    ] as const) {
      const { data: business } = await admin
        .from('dealerships')
        .select('slug, verification_status')
        .eq('id', id)
        .single();
      expect(business?.verification_status).toBeNull();

      // Its own row (its registered address, the phone and email Carza reaches it on) is its team's
      // and Carza's. Nobody else gets it, by id or as a dealership's page by slug.
      for (const stranger of [anon(), outsider.client, rivalOwner.client, dealerOwner.client]) {
        const byId = await stranger
          .from('dealerships')
          .select('id, phone, address_line1')
          .eq('id', id);
        expect(byId.data).toEqual([]);
        const bySlug = await stranger.from('dealerships').select('id').eq('slug', business!.slug);
        expect(bySlug.data).toEqual([]);
      }
      for (const insider of [itsOwner, carza])
        expect(
          (await insider.client.from('dealerships').select('id').eq('id', id)).data,
        ).toHaveLength(1);

      // No Dealer Tools: not a car, not even a draft, and none of a dealership's numbers.
      await expect(
        createListing(itsOwner, { dealershipId: id, status: 'draft' }),
      ).rejects.toMatchObject({ code: '42501' });
      const views = await itsOwner.client.rpc('dealer_listing_views', { p_dealership_id: id });
      expect(views.error?.code).toBe('P0002');
    }

    // The listing is public for the approved one, and the business behind it still is not.
    const { data: card } = await anon()
      .from('service_shops')
      .select('name, business:dealerships ( phone, address_line1 )')
      .eq('dealership_id', shop)
      .single();
    expect(card).toMatchObject({ business: null });

    // An approved dealership is public and its people have the tools: the refusals above are about
    // what the business is, not about the question.
    expect((await anon().from('dealerships').select('id').eq('id', dealer)).data).toHaveLength(1);
    await expect(
      createListing(dealerOwner, { dealershipId: dealer, status: 'draft' }),
    ).resolves.toBeTruthy();
    const views = await dealerOwner.client.rpc('dealer_listing_views', { p_dealership_id: dealer });
    expect(views.error).toBeNull();
  });
});

describe('correcting an application', () => {
  it('is for the owner only, and only while the application is open', async () => {
    const applicant = await createUser('shopcorrect');
    const colleague = await createUser('shopcorrectadmin');
    const id = await createServiceShop(applicant, { status: 'pending' });
    await addMember(id, colleague, 'admin');
    const correct = (as: Client, details = serviceApplication()) =>
      as.rpc('update_service_application', { p_dealership_id: id, ...details });

    const before = await listing(id);
    for (const other of [colleague, outsider, rivalOwner, carza])
      expect((await correct(other.client)).error?.code).toBe('42501');
    expect((await correct(anon())).error?.code).toBe('42501');
    expect(await listing(id)).toEqual(before);

    // The owner, while it waits. A business that only runs a shop has no other details: its own row
    // follows the application.
    const next = serviceApplication({ p_description: 'Now with a paint booth.' });
    expect((await correct(applicant.client, next)).error).toBeNull();
    expect(await listing(id)).toMatchObject({
      name: next.p_name,
      description: 'Now with a paint booth.',
      status: 'pending',
    });
    const business = await admin.from('dealerships').select('name, email').eq('id', id).single();
    expect(business.data).toEqual({ name: next.p_name, email: next.p_email });

    // Sent back by Carza for more: correcting it puts it back in the queue.
    await setServiceShop(id, 'needs_info');
    expect((await correct(applicant.client)).error).toBeNull();
    expect(await statusOf(id)).toBe('pending');

    // Once Carza has decided, it is no longer the applicant's to change.
    for (const status of ['verified', 'rejected', 'suspended'] as const) {
      await setServiceShop(id, status);
      expect((await correct(applicant.client)).error?.code, status).toBe('42501');
      expect(await statusOf(id), status).toBe(status);
    }
  });

  it('is not for a shop that was added to a dealership: refused, and nothing is written', async () => {
    const boss = await createUser('shopdealerboss');
    const business = await createDealership(boss);
    await addServiceShop(business, { status: 'pending' });
    const own =
      'name, phone, email, website, address_line1, address_line2, postal_code, city, region, timezone, verification_status';
    const before = await admin.from('dealerships').select(own).eq('id', business).single();
    expect(before.data?.verification_status).toBe('verified');
    const listed = await listing(business);

    // The whole application rewrites the business it is sent for: right for a shop that is all its
    // business is, and for no other. (A shop that was added has update_added_service_shop.)
    const { error } = await boss.client.rpc('update_service_application', {
      p_dealership_id: business,
      ...serviceApplication({
        p_website: 'https://elsewhere.example',
        p_address_line1: '99 Other St',
        p_shop_address_line1: '5 Service Rd',
      }),
    });
    expect(error?.code).toBe('42501');

    expect(await listing(business)).toEqual(listed);
    const after = await admin.from('dealerships').select(own).eq('id', business).single();
    expect(after.data).toEqual(before.data);
  });
});

describe('Carza review', () => {
  it('only a Carza admin can decide, and never for a business they belong to', async () => {
    const applicant = await createUser('shopselfapprove');
    const id = await createServiceShop(applicant, { status: 'pending' });

    for (const other of [applicant, outsider]) {
      expect((await reviewShop(other, id, 'approve')).error?.code).toBe('42501');
      const version = await other.client.rpc('shop_review_version', {
        p_dealership_id: id,
        p_kind: 'service',
      });
      expect(version.error?.code).toBe('42501');
    }
    const visitor = await anon().rpc('review_shop_application', {
      p_dealership_id: id,
      p_kind: 'service',
      p_action: 'approve',
      p_seen_version: await shopReviewVersion(carza, id),
    });
    expect(visitor.error?.code).toBe('42501');

    // A Carza admin who is part of the business can't wave it through either.
    const insider = await createCarzaAdmin('shopinsider');
    await addMember(id, insider, 'admin');
    const own = await reviewShop(insider, id, 'approve');
    expect(own.error?.code).toBe('42501');
    expect(own.error?.message).toMatch(/belong to/);
    expect(await statusOf(id)).toBe('pending');
  });

  it('decides only on what it saw', async () => {
    const applicant = await createUser('shopflip');
    const id = await createServiceShop(applicant, { status: 'pending' });
    const seen = await shopReviewVersion(carza, id);

    // The applicant swaps in different details while the reviewer is reading the honest ones.
    const flip = await applicant.client.rpc('update_service_application', {
      p_dealership_id: id,
      ...serviceApplication({ p_name: 'Totally Different Body Shop' }),
    });
    expect(flip.error).toBeNull();
    const stale = await reviewShop(carza, id, 'approve', { seen });
    expect(stale.error?.code).toBe('P0001');
    expect(stale.error?.message).toMatch(/changed while you were reviewing/);
    // No version, or a made-up one, is no better.
    for (const made of ['', '0'.repeat(32)])
      expect((await reviewShop(carza, id, 'approve', { seen: made })).error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('pending');

    // Having looked again, the reviewer can decide.
    expect((await reviewShop(carza, id, 'approve')).data).toBe('verified');

    // The same once it is listed: the shop edits its listing, and clearing its website on the old view
    // is refused. (Suspending is the exception: see the next test.)
    const listed = await shopReviewVersion(carza, id);
    const edit = await applicant.client
      .from('service_shops')
      .update({ description: 'Changed since Carza looked.' })
      .eq('dealership_id', id)
      .select('dealership_id');
    expect(edit.data).toHaveLength(1);
    const late = await reviewShop(carza, id, 'review_website', { seen: listed });
    expect(late.error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('verified');
  });

  it('can always suspend: a shop that keeps editing its listing cannot keep itself listed', async () => {
    const busy = await createUser('shopbusy');
    const id = await createServiceShop(busy);
    const seen = await shopReviewVersion(carza, id);
    // The shop changes its listing after the reviewer's screen was drawn (it may, at any moment).
    await busy.client
      .from('service_shops')
      .update({ description: 'Edited while Carza was looking.' })
      .eq('dealership_id', id);
    expect(await shopReviewVersion(carza, id)).not.toBe(seen);
    // Anything that vouches for what the listing says is still refused on the old view...
    const website = await reviewShop(carza, id, 'review_website', { seen });
    expect(website.error?.message).toMatch(/changed while you were reviewing/);
    // ...but taking it down is not.
    const suspended = await reviewShop(carza, id, 'suspend', {
      seen,
      p_message: 'Reported for work that was never done.',
    });
    expect(suspended.error).toBeNull();
    expect(suspended.data).toBe('suspended');
    expect(await statusOf(id)).toBe('suspended');
    // Putting it back is a decision about what it says again: that needs the latest view.
    const back = await reviewShop(carza, id, 'reinstate', { seen });
    expect(back.error?.message).toMatch(/changed while you were reviewing/);
  });

  it('must say why when asking for more, declining or suspending', async () => {
    const applicant = await createUser('shopnomessage');
    const id = await createServiceShop(applicant, { status: 'pending' });
    for (const action of ['request_info', 'decline']) {
      expect((await reviewShop(carza, id, action)).error?.code, action).toBe('22023');
      expect((await reviewShop(carza, id, action, { p_message: '   ' })).error?.code, action).toBe(
        '22023',
      );
    }
    expect(await statusOf(id)).toBe('pending');
    await setServiceShop(id, 'verified');
    expect((await reviewShop(carza, id, 'suspend')).error?.code).toBe('22023');
    expect(await statusOf(id)).toBe('verified');
  });

  it('takes the steps a review has, and refuses any other', async () => {
    const [first, second] = await Promise.all([createUser('shopsteps'), createUser('shopsteps2')]);
    const [a, b] = await Promise.all([
      createServiceShop(first, { status: 'pending' }),
      createServiceShop(second, { status: 'pending' }),
    ]);
    const why = { p_message: 'Because.' };
    const step = async (id: string, action: string) =>
      (await reviewShop(carza, id, action, why)).data;
    const refuses = async (id: string, actions: string[]) => {
      const from = await statusOf(id);
      for (const action of actions) {
        const { error } = await reviewShop(carza, id, action, why);
        expect(error?.code, `${action} from ${from}`).toBe('P0001');
      }
      expect(await statusOf(id)).toBe(from);
    };

    // Waiting: can't be suspended, reinstated or reopened, and has no listed website to wave through.
    await refuses(a, ['suspend', 'reinstate', 'reopen', 'review_website', 'made_up']);
    expect(await step(a, 'request_info')).toBe('needs_info');
    // Sent back: Carza can approve or decline, and nothing else.
    await refuses(a, ['request_info', 'suspend', 'reinstate', 'reopen', 'review_website']);
    expect(await step(a, 'approve')).toBe('verified');
    // Approved: not again (a second reviewer with an old screen), and not declined or sent back.
    await refuses(a, ['approve', 'decline', 'request_info', 'reinstate', 'reopen']);
    expect(await step(a, 'review_website')).toBe('verified');
    expect(await step(a, 'suspend')).toBe('suspended');
    // Suspended: only reinstating is left.
    await refuses(a, ['approve', 'decline', 'request_info', 'suspend', 'reopen', 'review_website']);
    expect(await step(a, 'reinstate')).toBe('verified');

    expect(await step(b, 'decline')).toBe('rejected');
    // Declined: only reopening is left.
    await refuses(b, [
      'approve',
      'decline',
      'request_info',
      'suspend',
      'reinstate',
      'review_website',
    ]);
    expect(await step(b, 'reopen')).toBe('pending');
    expect(await step(b, 'request_info')).toBe('needs_info');
    expect(await step(b, 'decline')).toBe('rejected');

    // Each of those told the owner, by its own name.
    const told = async (user: TestUser) =>
      (
        await user.client
          .from('notifications')
          .select('type')
          .in('type', ['shop_approved', 'shop_needs_info', 'shop_declined', 'shop_suspended'])
          .order('created_at')
      ).data?.map((n) => n.type);
    expect(await told(first)).toEqual([
      'shop_needs_info',
      'shop_approved',
      'shop_suspended',
      'shop_approved',
    ]);
    expect(await told(second)).toEqual(['shop_declined', 'shop_needs_info', 'shop_declined']);

    // A decision about a kind of shop the business does not have decides nothing.
    const parts = await carza.client.rpc('review_shop_application', {
      p_dealership_id: b,
      p_kind: 'parts',
      p_action: 'reopen',
      p_seen_version: await shopReviewVersion(carza, b),
    });
    expect(parts.error?.code).toBe('22023');
    expect(await statusOf(b)).toBe('rejected');
  });

  it('reinstates only a shop it once approved', async () => {
    const applicant = await createUser('shopneverapproved');
    // Suspended without ever having been approved, as when an applicant's account is deleted.
    const id = await createServiceShop(applicant, { status: 'suspended' });
    const never = await reviewShop(carza, id, 'reinstate');
    expect(never.error?.code).toBe('P0001');
    expect(never.error?.message).toMatch(/never approved/);
    expect(await statusOf(id)).toBe('suspended');
  });

  it('approves only once an owner has confirmed their email', async () => {
    const founder = await createUser('shopfounder');
    const id = await createServiceShop(founder, { status: 'pending' });
    // The business is now in the hands of someone whose address was never confirmed.
    const heir = await createUnconfirmedUser('shopheir');
    await addMember(id, heir, 'owner');
    const left = await admin
      .from('dealership_members')
      .delete()
      .eq('dealership_id', id)
      .eq('user_id', founder.id);
    expect(left.error).toBeNull();

    const early = await reviewShop(carza, id, 'approve');
    expect(early.error?.code).toBe('P0001');
    expect(early.error?.message).toMatch(/confirmed their email/);
    expect(await statusOf(id)).toBe('pending');

    await admin.auth.admin.updateUserById(heir.id, { email_confirm: true });
    expect((await reviewShop(carza, id, 'approve')).data).toBe('verified');
  });

  it('walks the whole path, telling the owner each time and keeping the record', async () => {
    const applicant = await createUser('shoplifecycle');
    const sent = serviceApplication();
    const { data: id } = await applicant.client.rpc('submit_service_application', sent);
    deleteAfterwards(id!);
    const { slug } = await listing(id!);
    const isPublic = async () => (await sees(anon(), id!, slug)).bySlug === 1;

    // Carza asks for more. The applicant can read why, and nothing is public.
    const ask = await reviewShop(carza, id!, 'request_info', {
      p_message: 'Which insurers do you work with?',
      p_internal_note: 'The address looks residential. Check the state lookup.',
    });
    expect(ask.data).toBe('needs_info');
    const application = await applicant.client
      .from('shop_applications')
      .select('review_message')
      .eq('dealership_id', id!)
      .single();
    expect(application.data?.review_message).toBe('Which insurers do you work with?');
    expect(await isPublic()).toBe(false);

    // The applicant answers and sends it back.
    const resubmit = await applicant.client.rpc('update_service_application', {
      p_dealership_id: id!,
      ...sent,
      p_note: 'All the major ones.',
    });
    expect(resubmit.error).toBeNull();
    expect(await statusOf(id!)).toBe('pending');
    expect(await isPublic()).toBe(false);

    // Approved: listed.
    expect((await reviewShop(carza, id!, 'approve')).data).toBe('verified');
    expect(await isPublic()).toBe(true);

    // Suspended: gone at once. The shop can't lift it, by the function or by hand.
    expect(
      (await reviewShop(carza, id!, 'suspend', { p_message: 'Complaints under review.' })).data,
    ).toBe('suspended');
    expect(await isPublic()).toBe(false);
    expect((await reviewShop(applicant, id!, 'reinstate')).error?.code).toBe('42501');
    const byHand = await applicant.client
      .from('service_shops')
      .update({ status: 'verified' })
      .eq('dealership_id', id!);
    expect(byHand.error?.code).toBe('42501');
    expect(await statusOf(id!)).toBe('suspended');

    // Reinstated by Carza: listed again.
    expect((await reviewShop(carza, id!, 'reinstate')).data).toBe('verified');
    expect(await isPublic()).toBe(true);

    // The owner was told each time, about this shop, as a service shop.
    const { data: told } = await applicant.client
      .from('notifications')
      .select('type, data')
      .in('type', ['shop_approved', 'shop_needs_info', 'shop_declined', 'shop_suspended'])
      .order('created_at');
    expect(told?.map((n) => n.type)).toEqual([
      'shop_needs_info',
      'shop_approved',
      'shop_suspended',
      'shop_approved',
    ]);
    for (const note of told ?? [])
      expect(note.data).toMatchObject({
        kind: 'service',
        dealership_id: id,
        dealership_name: sent.p_name,
      });

    // The record has every step. Carza's private note is there for Carza and nobody else.
    const record = async (as: TestUser) =>
      (
        await as.client
          .from('dealership_audit_log')
          .select('action, internal, actor_kind')
          .eq('dealership_id', id!)
          .in('entity_type', ['application', 'service_shop'])
          .order('id')
      ).data ?? [];
    const asCarza = await record(carza);
    expect(asCarza.map((r) => r.action)).toEqual([
      'application.submitted',
      'application.info_requested',
      'application.note',
      'application.resubmitted',
      'application.approved',
      'service_shop.suspended',
      'service_shop.reinstated',
    ]);
    expect(asCarza.find((r) => r.action === 'application.note')).toMatchObject({
      internal: true,
      actor_kind: 'carza',
    });
    expect(asCarza.find((r) => r.action === 'application.approved')?.actor_kind).toBe('carza');
    const asOwner = await record(applicant);
    expect(asOwner.map((r) => r.action)).toEqual(
      asCarza.map((r) => r.action).filter((action) => action !== 'application.note'),
    );
    expect(asOwner.some((r) => r.internal)).toBe(false);
    expect(await record(outsider)).toEqual([]);
  });

  it('shows the business’s website on the listing only while Carza has looked at it', async () => {
    const applicant = await createUser('shopwebsite');
    const { data: id } = await applicant.client.rpc(
      'submit_service_application',
      serviceApplication({ p_website: 'https://first.example' }),
    );
    deleteAfterwards(id!);
    expect((await listing(id!)).website).toBeNull();

    // Approving covers the website as it stands.
    expect((await reviewShop(carza, id!, 'approve')).data).toBe('verified');
    const shown = async () =>
      (await anon().from('service_shops').select('website').eq('dealership_id', id!).single()).data;
    expect(await shown()).toEqual({ website: 'https://first.example' });

    // The owner changes the business's website: the link is off the listing until Carza has looked.
    const changed = await applicant.client
      .from('dealerships')
      .update({ website: 'https://second.example' })
      .eq('id', id!)
      .select('id');
    expect(changed.data).toHaveLength(1);
    expect(await shown()).toEqual({ website: null });

    expect((await reviewShop(carza, id!, 'review_website')).data).toBe('verified');
    expect(await shown()).toEqual({ website: 'https://second.example' });
  });
});

describe('the business, whatever its kinds', () => {
  const invite = (as: TestUser, business: string, email: string, as_role: 'staff' | 'admin') =>
    as.client.rpc('create_dealership_invitation', {
      p_dealership_id: business,
      p_email: email,
      p_role: as_role,
    });
  const setRole = (as: TestUser, business: string, who: TestUser, to: 'staff' | 'admin') =>
    as.client
      .from('dealership_members')
      .update({ role: to })
      .eq('dealership_id', business)
      .eq('user_id', who.id)
      .select('role');
  const remove = (as: TestUser, business: string, who: TestUser) =>
    as.client
      .from('dealership_members')
      .delete()
      .eq('dealership_id', business)
      .eq('user_id', who.id)
      .select('user_id');
  const editDetails = (as: TestUser, business: string, phone: string) =>
    as.client.from('dealerships').update({ phone }).eq('id', business).select('phone');
  const reserveLogo = (as: TestUser, business: string) =>
    as.client.rpc('reserve_upload', {
      p_bucket: 'dealership-logos',
      p_target_id: business,
      p_content_type: 'image/png',
    });
  const someone = () => `hire-${randomUUID().slice(0, 8)}@rls.test`;

  it('an approved shop’s owner and admins run its team, its own details and its logo', async () => {
    const hire = await createUser('shophire');
    await addMember(shop, hire, 'staff');

    // Invitations: made, seen, revoked.
    for (const inviter of [owner, shopAdmin]) {
      const email = someone();
      const sent = await invite(inviter, shop, email, 'staff');
      expect(sent.error).toBeNull();
      expect(sent.data).toMatch(/^[0-9a-f]{64}$/);
      const open = await inviter.client
        .from('dealership_invitations')
        .select('email, invited_by')
        .eq('dealership_id', shop)
        .eq('email', email);
      expect(open.data).toEqual([{ email, invited_by: inviter.id }]);
      const revoked = await inviter.client
        .from('dealership_invitations')
        .delete()
        .eq('dealership_id', shop)
        .eq('email', email)
        .select('id');
      expect(revoked.data).toHaveLength(1);
    }

    // Roles and removals.
    expect((await setRole(shopAdmin, shop, hire, 'admin')).data).toEqual([{ role: 'admin' }]);
    expect((await setRole(owner, shop, hire, 'staff')).data).toEqual([{ role: 'staff' }]);
    expect((await remove(shopAdmin, shop, hire)).data).toHaveLength(1);
    expect(await role(hire, shop)).toBeNull();

    // The business's own details, and its logo.
    expect((await editDetails(owner, shop, '(212) 555-0101')).data).toEqual([
      { phone: '(212) 555-0101' },
    ]);
    expect((await editDetails(shopAdmin, shop, '(212) 555-0102')).data).toEqual([
      { phone: '(212) 555-0102' },
    ]);
    for (const member of [owner, shopAdmin]) {
      const slot = await reserveLogo(member, shop);
      expect(slot.error).toBeNull();
      expect(slot.data).toMatch(new RegExp(`^${shop}/[0-9a-f-]{36}\\.png$`));
    }
  });

  it('none of it before Carza has approved anything, and never for staff or another business', async () => {
    // The owner of a business whose shop is still waiting.
    expect((await invite(pendingOwner, pending, someone(), 'staff')).error?.code).toBe('42501');
    expect((await setRole(pendingOwner, pending, pendingHire, 'admin')).data ?? []).toEqual([]);
    expect((await remove(pendingOwner, pending, pendingHire)).data ?? []).toEqual([]);
    expect((await editDetails(pendingOwner, pending, '(212) 555-0103')).data ?? []).toEqual([]);
    expect((await reserveLogo(pendingOwner, pending)).error?.code).toBe('42501');
    expect(await role(pendingHire, pending)).toBe('staff');

    // Staff of an approved shop, and the owner of another one.
    const before = await admin.from('dealerships').select('phone').eq('id', shop).single();
    for (const other of [staff, rivalOwner]) {
      expect((await invite(other, shop, someone(), 'staff')).error?.code).toBe('42501');
      expect((await setRole(other, shop, staff, 'admin')).data ?? []).toEqual([]);
      expect((await remove(other, shop, shopAdmin)).data ?? []).toEqual([]);
      expect((await editDetails(other, shop, '(212) 555-0104')).data ?? []).toEqual([]);
      expect((await reserveLogo(other, shop)).error?.code).toBe('42501');
    }
    expect(await role(staff, shop)).toBe('staff');
    expect(await role(shopAdmin, shop)).toBe('admin');
    expect((await admin.from('dealerships').select('phone').eq('id', shop).single()).data).toEqual(
      before.data,
    );
  });

  it('a dealership’s own row stays the dealership’s: an approved shop next to it does not open it', async () => {
    // A business whose dealer application is still waiting, with a shop Carza has approved.
    const mixedOwner = await createUser('shopmixed');
    const mixed = await createDealership(mixedOwner, { verified: false });
    await addServiceShop(mixed);
    const before = await admin
      .from('dealerships')
      .select('phone, website')
      .eq('id', mixed)
      .single();
    const edit = await mixedOwner.client
      .from('dealerships')
      .update({ phone: '(212) 555-0199', website: 'https://changed.example' })
      .eq('id', mixed)
      .select('id');
    // Not theirs to edit directly while Carza has not approved the DEALERSHIP: an open dealer
    // application is corrected through its own function, and what it says is what Carza reviews.
    expect(edit.data ?? []).toEqual([]);
    const after = await admin.from('dealerships').select('phone, website').eq('id', mixed).single();
    expect(after.data).toEqual(before.data);
    // Its shop's listing is another matter: that is the approved shop's to change.
    const listingEdit = await mixedOwner.client
      .from('service_shops')
      .update({ description: 'Body work for every make.' })
      .eq('dealership_id', mixed)
      .select('dealership_id');
    expect(listingEdit.data).toHaveLength(1);
  });

  it('an invitation says whether it leads into a dealership, and works into a shop', async () => {
    const preview = async (token: string) =>
      (await anon().rpc('preview_dealership_invitation', { p_token: token })).data ?? [];
    const invitee = await createUser('shopinvitee');
    const { data: business } = await admin
      .from('dealerships')
      .select('name')
      .eq('id', rival)
      .single();

    const { data: token } = await invite(rivalOwner, rival, invitee.email, 'admin');
    expect(await preview(token!)).toEqual([
      expect.objectContaining({ dealership_name: business?.name, role: 'admin', dealer: false }),
    ]);
    const accepted = await invitee.client.rpc('accept_dealership_invitation', { p_token: token! });
    expect(accepted.data).toBe(rival);
    expect(await role(invitee, rival)).toBe('admin');
    expect(await preview(token!)).toEqual([]);

    // The same kind of link into an approved dealership says so.
    const { data: dealerToken } = await invite(dealerOwner, dealer, someone(), 'staff');
    expect(await preview(dealerToken!)).toEqual([expect.objectContaining({ dealer: true })]);
  });

  it('when its last owner’s account is deleted, its shop is suspended', async () => {
    const [first, second, hire] = await Promise.all([
      createUser('shopowner1'),
      createUser('shopowner2'),
      createUser('shoporphan'),
    ]);
    const id = await createServiceShop(first);
    await Promise.all([addMember(id, second, 'owner'), addMember(id, hire, 'staff')]);
    const { slug } = await listing(id);

    // One owner goes: the other is still in charge, and nothing changes.
    expect((await admin.auth.admin.deleteUser(first.id)).error).toBeNull();
    expect(await statusOf(id)).toBe('verified');
    expect(await sees(anon(), id, slug)).toEqual({ byId: 1, bySlug: 1 });

    // The last one goes: nobody is in charge of what the listing says.
    expect((await admin.auth.admin.deleteUser(second.id)).error).toBeNull();
    expect(await statusOf(id)).toBe('suspended');
    expect(await sees(anon(), id, slug)).toEqual({ byId: 0, bySlug: 0 });
  });
});

describe('reporting a shop', () => {
  const report = (as: TestUser, id: string) =>
    as.client.from('reports').insert({
      target_type: 'service_shop',
      target_id: id,
      reason: 'misleading',
      details: 'Charged for work that was never done.',
    });
  const reportsOn = async (ids: string[]) =>
    (
      await admin
        .from('reports')
        .select('target_id')
        .eq('target_type', 'service_shop')
        .in('target_id', ids)
    ).data ?? [];

  // A report outlives its reporter's account, so these are removed by hand.
  afterAll(async () => {
    await admin.from('reports').delete().eq('target_type', 'service_shop').in('target_id', [shop]);
  });

  it('a member reports a listed shop, and the report keeps what its listing said', async () => {
    const { name, slug } = await listing(shop);
    expect((await report(outsider, shop)).error).toBeNull();

    const { data } = await outsider.client
      .from('reports')
      .select('target_snapshot, status')
      .eq('target_type', 'service_shop')
      .eq('target_id', shop)
      .single();
    expect(data?.status).toBe('open');
    expect(data?.target_snapshot).toMatchObject({ name, slug, city: 'New York' });
    // The shop does not learn that it was reported, or by whom.
    expect((await owner.client.from('reports').select('id').eq('target_id', shop)).data).toEqual(
      [],
    );
  });

  it('not a shop they cannot see, and not their own', async () => {
    const hiddenOwner = await createUser('shopunlisted');
    const hidden = await createServiceShop(hiddenOwner, { status: 'pending' });
    for (const [status, paused] of UNLISTED) {
      await setServiceShop(hidden, status, paused);
      expect((await report(outsider, hidden)).error?.code, paused ? 'paused' : status).toBe(
        '42501',
      );
    }
    for (const member of [owner, shopAdmin, staff])
      expect((await report(member, shop)).error?.code).toBe('42501');
    // Carza's own admins see every listing, and a shop's own people see theirs, but nothing was filed.
    expect(await reportsOn([hidden])).toEqual([]);
    expect((await reportsOn([shop])).length).toBeLessThanOrEqual(1);
  });
});
