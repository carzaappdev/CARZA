import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/database.types';
import {
  admin,
  anon,
  catalogIds,
  cleanup,
  createCarzaAdmin,
  createUser,
  type TestUser,
} from './helpers';

// Private listings: a member selling their own car. Only members with Carza's badge sell, up to five
// cars at a time (drafts and paused cars count); a car needs a photo to go on sale; taking the badge
// back pauses the member's cars; a sold or removed car's facts are final; the seller's phone number is
// theirs alone, shown to other signed-in members only while the car is on sale. Every test makes its
// own sellers; the people below only ever look or try, and never change anything that lasts.

type Client = TestUser['client'];
type Status = Database['public']['Enums']['listing_status'];
type CarArgs = Database['public']['Functions']['create_private_listing']['Args'];

const ZIP = '84101';
const POINT = 'SRID=4326;POINT(-111.89 40.76)';

let carza: TestUser;
/** Signed in, with no badge and no cars. */
let member: TestUser;
let makeId: number;
let modelId: number;
/** A second ZIP code the catalog knows, for moving a car. */
let otherZip: { code: string; city: string; region: string };

beforeAll(async () => {
  [carza, member] = await Promise.all([createCarzaAdmin('plcarza'), createUser('plmember')]);
  ({ makeId, modelId } = await catalogIds());
  const { data, error } = await admin
    .from('postal_codes')
    .select('code, city, region')
    .neq('code', ZIP)
    .not('city', 'is', null)
    .not('region', 'is', null)
    .order('code')
    .limit(1)
    .single();
  if (error) throw error;
  otherZip = { code: data.code, city: data.city!, region: data.region! };
});
afterAll(cleanup);

/** Carza gives or takes back the blue badge, the way the admin screen does. */
const give = async (to: TestUser, verified: boolean) => {
  const { error } = await carza.client.rpc('set_verified', {
    p_user_id: to.id,
    p_verified: verified,
  });
  if (error) throw error;
};

/** A member with the blue badge. */
const newSeller = async (label = 'plseller') => {
  const user = await createUser(label);
  await give(user, true);
  return user;
};

const car = (overrides: Partial<CarArgs> = {}): CarArgs => ({
  p_year: 2019,
  p_make_id: makeId,
  p_model_id: modelId,
  p_mileage: 58_000,
  p_price_cents: 2_450_000,
  p_postal_code: ZIP,
  ...overrides,
});

const create = (as: TestUser, overrides: Partial<CarArgs> = {}) =>
  as.client.rpc('create_private_listing', car(overrides));

/** Adds a car as a draft, and answers with its listing's id. */
const addCar = async (as: TestUser, overrides: Partial<CarArgs> = {}) => {
  const { data, error } = await create(as, overrides);
  if (error || !data) throw error ?? new Error('create_private_listing failed');
  return data;
};

const edit = (as: TestUser, listingId: string, overrides: Partial<CarArgs> = {}) =>
  as.client.rpc('update_private_listing', { p_listing_id: listingId, ...car(overrides) });

const addPhoto = (as: TestUser, listingId: string) =>
  as.client.from('listing_photos').insert({
    listing_id: listingId,
    storage_path: `${listingId}/${randomUUID()}.jpg`,
    position: 0,
    width: 1600,
    height: 1200,
  });

/** Changes a listing's status directly, answering with the rows it changed. */
const setStatus = (as: Client, listingId: string, status: Status) =>
  as.from('listings').update({ status }).eq('id', listingId).select('id');

const statusOf = async (id: string) =>
  (await admin.from('listings').select('status').eq('id', id).single()).data?.status;

/** A car of `as`'s own, with a photo, on sale. */
const carOnSale = async (as: TestUser, overrides: Partial<CarArgs> = {}) => {
  const id = await addCar(as, overrides);
  const photo = await addPhoto(as, id);
  if (photo.error) throw photo.error;
  const { error } = await setStatus(as.client, id, 'active');
  if (error) throw error;
  return id;
};

/** What the tables hold for a seller (read past RLS, to check what was written). */
const listingsOf = async (seller: TestUser) =>
  (await admin.from('listings').select('id, status').eq('seller_user_id', seller.id)).data ?? [];
const vehiclesOf = async (seller: TestUser) =>
  (await admin.from('vehicles').select('id').eq('owner_user_id', seller.id)).data ?? [];

/** The vehicle and listing written straight to the tables, as the app's API would let anyone try. */
const insertDirect = async (as: TestUser, listing: Record<string, unknown> = {}) => {
  const { data: vehicle, error } = await as.client
    .from('vehicles')
    .insert({
      owner_user_id: as.id,
      year: 2018,
      make_id: makeId,
      model_id: modelId,
      mileage: 70_000,
    })
    .select('id')
    .single();
  if (error) throw error;
  return as.client
    .from('listings')
    .insert({
      vehicle_id: vehicle.id,
      seller_user_id: as.id,
      status: 'draft',
      price_cents: 1_800_000,
      location: POINT,
      city: 'Salt Lake City',
      region: 'UT',
      ...listing,
    } as never)
    .select('id, status, condition')
    .single();
};

const phoneFor = async (as: Client, listingId: string) => {
  const { data, error } = await as.rpc('listing_seller_phone', { p_listing_id: listingId });
  if (error) throw error;
  return data;
};

describe('who may sell', () => {
  it('a member with the blue badge adds a car: a used car, as a draft, placed by its ZIP code', async () => {
    const seller = await newSeller();
    const id = await addCar(seller, { p_trim_level: ' Sport ' });
    const { data } = await seller.client
      .from('listings')
      .select(
        'status, condition, price_cents, city, region, location, seller_user_id, vehicle:vehicles!listings_vehicle_id_fkey ( owner_user_id, year, mileage, trim_level )',
      )
      .eq('id', id)
      .single();
    expect(data).toMatchObject({
      status: 'draft',
      condition: 'used',
      price_cents: 2_450_000,
      city: 'Salt Lake City',
      region: 'UT',
      seller_user_id: seller.id,
      vehicle: { owner_user_id: seller.id, year: 2019, mileage: 58_000, trim_level: 'Sport' },
    });
    // The public point is near the ZIP code, not necessarily on it: only that there is one is asserted.
    expect(data?.location).toBeTruthy();
    const { data: place } = await seller.client
      .from('listing_private_locations')
      .select('postal_code, phone')
      .eq('listing_id', id)
      .single();
    expect(place).toEqual({ postal_code: ZIP, phone: null });
  });

  it('a member without a badge is refused, through the function and by writing the tables', async () => {
    const plain = await createUser('plplain');
    const viaRpc = await create(plain);
    expect(viaRpc.error?.code).toBe('42501');
    expect(viaRpc.error?.message).toBe('Selling a car on Carza is for verified members.');
    const direct = await insertDirect(plain);
    expect(direct.error?.code).toBe('42501');
    expect(await listingsOf(plain)).toEqual([]);
  });

  it('anon cannot call the function', async () => {
    const { error } = await anon().rpc('create_private_listing', car());
    expect(error?.code).toBe('42501');
  });
});

describe('writing a listing straight to the table, as a badged member', () => {
  it('cannot start on sale: a new listing is a draft', async () => {
    const seller = await newSeller();
    const { error } = await insertDirect(seller, { status: 'active' });
    expect(error?.code).toBe('P0001');
    expect(await listingsOf(seller)).toEqual([]);
  });

  it('stores a certified or new car as used', async () => {
    const seller = await newSeller();
    for (const condition of ['certified', 'new']) {
      const { data, error } = await insertDirect(seller, { condition });
      expect(error, condition).toBeNull();
      expect(data, condition).toMatchObject({ status: 'draft', condition: 'used' });
    }
  });
});

describe('five cars at a time', () => {
  it('five fit and the sixth is refused; removing one or selling one makes room', async () => {
    const seller = await newSeller();
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push(await addCar(seller));
    const sixth = await create(seller);
    expect(sixth.error?.code).toBe('CZ409');
    // Directly, too.
    expect((await insertDirect(seller)).error?.code).toBe('CZ409');

    // A paused car still counts.
    const live = ids[0]!;
    expect((await addPhoto(seller, live)).error).toBeNull();
    expect((await setStatus(seller.client, live, 'active')).error).toBeNull();
    expect((await setStatus(seller.client, live, 'paused')).error).toBeNull();
    expect((await create(seller)).error?.code).toBe('CZ409');

    // Removed: room for one more.
    expect((await setStatus(seller.client, ids[1]!, 'removed')).data).toHaveLength(1);
    await addCar(seller);
    expect((await create(seller)).error?.code).toBe('CZ409');

    // Sold: room for one more.
    expect((await setStatus(seller.client, live, 'sold')).data).toHaveLength(1);
    await addCar(seller);
    expect((await create(seller)).error?.code).toBe('CZ409');

    const statuses = (await listingsOf(seller)).map((r) => r.status).sort();
    expect(statuses).toEqual(['draft', 'draft', 'draft', 'draft', 'draft', 'removed', 'sold']);
  });

  it('adding eight at the same moment gives exactly five, and nothing half-made from the rest', async () => {
    const seller = await newSeller();
    const results = await Promise.all(Array.from({ length: 8 }, () => create(seller)));
    expect(results.filter((r) => !r.error)).toHaveLength(5);
    for (const failed of results.filter((r) => r.error)) expect(failed.error?.code).toBe('CZ409');
    expect(await listingsOf(seller)).toHaveLength(5);
    expect(await vehiclesOf(seller)).toHaveLength(5);
  });
});

describe('putting a car on sale', () => {
  it('needs a photo', async () => {
    const seller = await newSeller();
    const id = await addCar(seller);
    const bare = await setStatus(seller.client, id, 'active');
    expect(bare.error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('draft');
    expect((await addPhoto(seller, id)).error).toBeNull();
    const withPhoto = await setStatus(seller.client, id, 'active');
    expect(withPhoto.error).toBeNull();
    expect(withPhoto.data).toEqual([{ id }]);
    expect(await statusOf(id)).toBe('active');
  });

  it('is refused once the badge is taken back, from a draft or from paused; it works again when the badge returns', async () => {
    const seller = await newSeller();
    const draft = await addCar(seller);
    expect((await addPhoto(seller, draft)).error).toBeNull();
    const paused = await carOnSale(seller);
    expect((await setStatus(seller.client, paused, 'paused')).error).toBeNull();

    await give(seller, false);
    for (const id of [draft, paused]) {
      const { error } = await setStatus(seller.client, id, 'active');
      expect(error?.code).toBe('42501');
      expect(error?.message).toBe('Selling a car on Carza is for verified members.');
    }
    expect(await statusOf(draft)).toBe('draft');
    expect(await statusOf(paused)).toBe('paused');

    await give(seller, true);
    for (const id of [draft, paused])
      expect((await setStatus(seller.client, id, 'active')).error).toBeNull();
  });

  it('the seller pauses, resumes, marks sold and removes their own car', async () => {
    const seller = await newSeller();
    const id = await carOnSale(seller);
    for (const status of ['paused', 'active', 'sold'] as const) {
      const { data, error } = await setStatus(seller.client, id, status);
      expect(error, status).toBeNull();
      expect(data, status).toEqual([{ id }]);
      expect(await statusOf(id)).toBe(status);
    }
    const other = await carOnSale(seller);
    expect((await setStatus(seller.client, other, 'removed')).data).toEqual([{ id: other }]);
    expect(await statusOf(other)).toBe('removed');
  });

  it('another member cannot change its status or its details', async () => {
    const seller = await newSeller();
    const other = await newSeller('plother');
    const draft = await addCar(seller);
    expect((await addPhoto(seller, draft)).error).toBeNull();
    const live = await carOnSale(seller);

    for (const as of [other, member]) {
      expect((await setStatus(as.client, draft, 'active')).data ?? []).toEqual([]);
      for (const status of ['paused', 'sold', 'removed'] as const)
        expect((await setStatus(as.client, live, status)).data ?? [], status).toEqual([]);
      const price = await as.client
        .from('listings')
        .update({ price_cents: 100_000 })
        .eq('id', live)
        .select('id');
      expect(price.data ?? []).toEqual([]);
      expect((await edit(as, live, { p_price_cents: 100_000 })).error?.code).toBe('P0002');
      expect((await addPhoto(as, live)).error?.code).toBe('42501');
    }
    expect(await statusOf(draft)).toBe('draft');
    expect(await statusOf(live)).toBe('active');
    expect(
      (await admin.from('listings').select('price_cents').eq('id', live).single()).data
        ?.price_cents,
    ).toBe(2_450_000);
  });
});

describe('when Carza takes a badge back', () => {
  it('the member’s cars on sale are paused, drafts stay drafts, nothing is deleted, and nobody else’s cars change', async () => {
    const [seller, bystander] = await Promise.all([newSeller(), newSeller('plbystander')]);
    const live = await carOnSale(seller);
    const pending = await carOnSale(seller);
    expect((await setStatus(seller.client, pending, 'pending')).error).toBeNull();
    const draft = await addCar(seller);
    const theirs = await carOnSale(bystander);
    const vehiclesBefore = await vehiclesOf(seller);

    await give(seller, false);

    expect(await statusOf(live)).toBe('paused');
    expect(await statusOf(pending)).toBe('paused');
    expect(await statusOf(draft)).toBe('draft');
    expect((await listingsOf(seller)).map((r) => r.id).sort()).toEqual(
      [live, pending, draft].sort(),
    );
    expect(await vehiclesOf(seller)).toEqual(vehiclesBefore);
    const photos = await admin
      .from('listing_photos')
      .select('id')
      .in('listing_id', [live, pending]);
    expect(photos.data).toHaveLength(2);
    expect(await statusOf(theirs)).toBe('active');
    // Off the Marketplace for everyone else, still the seller's.
    expect((await anon().from('listings').select('id').eq('id', live)).data).toEqual([]);
    expect((await seller.client.from('listings').select('id').eq('id', live)).data).toEqual([
      { id: live },
    ]);
  });
});

describe('editing a car', () => {
  it('changes its facts, price, place and phone together', async () => {
    const seller = await newSeller();
    const id = await addCar(seller, { p_phone: '(801) 555-0142' });
    const { error } = await edit(seller, id, {
      p_year: 2021,
      p_mileage: 31_000,
      p_price_cents: 2_990_000,
      p_postal_code: otherZip.code,
      p_trim_level: 'Touring',
      p_exterior_color: ' Blue ',
      p_description: 'One owner.',
      p_phone: '801-555-0199',
    });
    expect(error).toBeNull();
    const { data } = await seller.client
      .from('listings')
      .select(
        'price_cents, description, city, region, vehicle:vehicles!listings_vehicle_id_fkey ( year, mileage, trim_level, exterior_color )',
      )
      .eq('id', id)
      .single();
    expect(data).toEqual({
      price_cents: 2_990_000,
      description: 'One owner.',
      city: otherZip.city,
      region: otherZip.region,
      vehicle: { year: 2021, mileage: 31_000, trim_level: 'Touring', exterior_color: 'Blue' },
    });
    const { data: place } = await seller.client
      .from('listing_private_locations')
      .select('postal_code, phone')
      .eq('listing_id', id)
      .single();
    expect(place).toEqual({ postal_code: otherZip.code, phone: '801-555-0199' });
  });

  it('refuses a ZIP code it does not know, and changes nothing', async () => {
    const seller = await newSeller();
    const id = await addCar(seller);
    const { error } = await edit(seller, id, { p_postal_code: '00000', p_price_cents: 999_000 });
    expect(error?.code).toBe('22023');
    expect(
      (await admin.from('listings').select('price_cents, city').eq('id', id).single()).data,
    ).toEqual({ price_cents: 2_450_000, city: 'Salt Lake City' });
    // Adding a car there is refused too.
    expect((await create(seller, { p_postal_code: '00000' })).error?.code).toBe('22023');
    expect(await listingsOf(seller)).toHaveLength(1);
  });

  it('a car that is not the member’s, or not there, is not found', async () => {
    const seller = await newSeller();
    const id = await addCar(seller);
    expect((await edit(member, id)).error?.code).toBe('P0002');
    expect((await edit(seller, randomUUID())).error?.code).toBe('P0002');
  });

  it('a sold or removed car is final: neither the function nor a direct write of its vehicle changes it', async () => {
    const seller = await newSeller();
    const sold = await carOnSale(seller);
    const removed = await addCar(seller);
    const { data: rows } = await admin
      .from('listings')
      .select('id, vehicle_id')
      .in('id', [sold, removed]);
    const vehicleOf = new Map(rows?.map((r) => [r.id, r.vehicle_id]));

    // Before: the owner can correct the car.
    const before = await seller.client
      .from('vehicles')
      .update({ mileage: 58_100 })
      .eq('id', vehicleOf.get(sold)!)
      .select('id');
    expect(before.data).toHaveLength(1);

    expect((await setStatus(seller.client, sold, 'sold')).error).toBeNull();
    expect((await setStatus(seller.client, removed, 'removed')).error).toBeNull();
    for (const id of [sold, removed]) {
      const { error } = await edit(seller, id, { p_mileage: 1 });
      expect(error?.code, id).toBe('P0001');
      const direct = await seller.client
        .from('vehicles')
        .update({ mileage: 1, year: 2001 })
        .eq('id', vehicleOf.get(id)!)
        .select('id');
      expect(direct.data ?? [], id).toEqual([]);
    }
    const { data: vehicles } = await admin
      .from('vehicles')
      .select('mileage')
      .in('id', [vehicleOf.get(sold)!, vehicleOf.get(removed)!]);
    expect(vehicles?.map((v) => v.mileage).sort()).toEqual([58_000, 58_100]);
  });
});

describe('the seller’s phone number', () => {
  const PHONE = '(801) 555-0142';

  it('is the seller’s to read in their private details; another member reads nothing, and anon is refused', async () => {
    const seller = await newSeller();
    const id = await carOnSale(seller, { p_phone: PHONE });
    const read = (as: Client) =>
      as.from('listing_private_locations').select('phone').eq('listing_id', id);
    expect((await read(seller.client)).data).toEqual([{ phone: PHONE }]);
    expect((await read(member.client)).data).toEqual([]);
    const asAnon = await read(anon());
    expect(asAnon.error?.code).toBe('42501');
    expect(asAnon.data).toBeNull();
  });

  it('is shown to another signed-in member while the car is on sale or pending, and to the seller always', async () => {
    const seller = await newSeller();
    const viewer = await createUser('plviewer');
    const id = await addCar(seller, { p_phone: PHONE });
    expect(await phoneFor(seller.client, id)).toBe(PHONE);
    expect(await phoneFor(viewer.client, id)).toBeNull();

    expect((await addPhoto(seller, id)).error).toBeNull();
    expect((await setStatus(seller.client, id, 'active')).error).toBeNull();
    expect(await phoneFor(viewer.client, id)).toBe(PHONE);
    expect((await setStatus(seller.client, id, 'pending')).error).toBeNull();
    expect(await phoneFor(viewer.client, id)).toBe(PHONE);
  });

  it('is hidden while the car is paused, and once it is sold', async () => {
    const seller = await newSeller();
    const viewer = await createUser('plviewer');
    const id = await carOnSale(seller, { p_phone: PHONE });
    expect((await setStatus(seller.client, id, 'paused')).error).toBeNull();
    expect(await phoneFor(viewer.client, id)).toBeNull();
    expect((await setStatus(seller.client, id, 'sold')).error).toBeNull();
    expect(await phoneFor(viewer.client, id)).toBeNull();
    expect(await phoneFor(seller.client, id)).toBe(PHONE);
  });

  it('is hidden across a block, whoever blocked whom', async () => {
    const seller = await newSeller();
    const [blocker, blocked] = await Promise.all([
      createUser('plblocker'),
      createUser('plblocked'),
    ]);
    const id = await carOnSale(seller, { p_phone: PHONE });
    expect(await phoneFor(blocker.client, id)).toBe(PHONE);
    expect(await phoneFor(blocked.client, id)).toBe(PHONE);

    expect(
      (await blocker.client.from('blocks').insert({ blocked_id: seller.id })).error,
    ).toBeNull();
    expect(
      (await seller.client.from('blocks').insert({ blocked_id: blocked.id })).error,
    ).toBeNull();
    expect(await phoneFor(blocker.client, id)).toBeNull();
    expect(await phoneFor(blocked.client, id)).toBeNull();
  });

  it('is nothing for a car with no phone, or a car that is not there', async () => {
    const seller = await newSeller();
    const viewer = await createUser('plviewer');
    const id = await carOnSale(seller);
    expect(await phoneFor(viewer.client, id)).toBeNull();
    expect(await phoneFor(seller.client, id)).toBeNull();
    expect(await phoneFor(viewer.client, randomUUID())).toBeNull();
  });

  it('anon cannot ask for it', async () => {
    const seller = await newSeller();
    const id = await carOnSale(seller, { p_phone: PHONE });
    const { data, error } = await anon().rpc('listing_seller_phone', { p_listing_id: id });
    expect(error?.code).toBe('42501');
    expect(data).toBeNull();
  });

  it('must look like a phone number', async () => {
    const seller = await newSeller();
    expect((await create(seller, { p_phone: 'call me' })).error?.code).toBe('23514');
    expect(await listingsOf(seller)).toEqual([]);
    const id = await addCar(seller);
    expect((await edit(seller, id, { p_phone: 'call me' })).error?.code).toBe('23514');
    expect(
      (await seller.client.from('listing_private_locations').select('phone').eq('listing_id', id))
        .data,
    ).toEqual([{ phone: null }]);
  });

  // The counters are in private.rate_limits, which the API does not reach. What can be seen from
  // outside is where the allowance runs out: 60 numbers an hour per member.
  it('stops after 60 lookups an hour by one member, answering nothing rather than an error', async () => {
    const hour = () => Math.floor(Date.now() / 3_600_000);
    const seller = await newSeller();
    const id = await carOnSale(seller, { p_phone: PHONE });
    // The hourly window starts again on the hour. A run that crosses it is made once more with a new
    // viewer: the second cannot cross it too.
    for (let again = false; ; again = true) {
      const started = hour();
      const viewer = await createUser('plcounter');
      const answers: (string | null)[] = [];
      for (let n = 0; n < 61; n++) answers.push(await phoneFor(viewer.client, id));
      if (hour() !== started && !again) continue;
      expect(answers.slice(0, 60)).toEqual(Array.from({ length: 60 }, () => PHONE));
      expect(answers[60]).toBeNull();
      // The seller is never counted out of their own number.
      expect(await phoneFor(seller.client, id)).toBe(PHONE);
      break;
    }
  }, 60_000);
});

describe('who sees a private listing', () => {
  it('a car on sale is public; a draft or a paused car is the seller’s alone', async () => {
    const seller = await newSeller();
    const draft = await addCar(seller);
    const live = await carOnSale(seller);
    const paused = await carOnSale(seller);
    expect((await setStatus(seller.client, paused, 'paused')).error).toBeNull();
    const ids = [draft, live, paused];
    const seen = async (as: Client) =>
      ((await as.from('listings').select('id').in('id', ids)).data ?? []).map((r) => r.id).sort();

    expect(await seen(anon())).toEqual([live]);
    expect(await seen(member.client)).toEqual([live]);
    expect(await seen(seller.client)).toEqual([...ids].sort());
  });
});
