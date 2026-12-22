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
// theirs alone, shown to other signed-in members only while the car is on sale, and forgotten when the
// seller ends the listing. Every test makes its own sellers; the people below only ever look or try,
// and never change anything that lasts.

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

/**
 * The vehicle and listing written straight to the tables, as the app's API would let anyone try. Pass
 * `vehicle_id` in `listing` to list a car the member already has instead of adding one.
 */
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

  it('naming someone else as the seller is refused the same way whoever they are, so nothing about them leaks', async () => {
    const [writer, plain, roomy, full] = await Promise.all([
      newSeller('plwriter'),
      createUser('plnamedplain'),
      newSeller('plnamedroomy'),
      newSeller('plnamedfull'),
    ]);
    await Promise.all(Array.from({ length: 5 }, () => addCar(full)));

    for (const named of [plain, roomy, full]) {
      const { error } = await insertDirect(writer, { seller_user_id: named.id });
      expect({ code: error?.code, message: error?.message }, named.email).toEqual({
        code: '42501',
        message: 'You can only list your own car.',
      });
    }
    expect(await listingsOf(writer)).toEqual([]);
    expect(await listingsOf(plain)).toEqual([]);
    expect(await listingsOf(roomy)).toEqual([]);
    expect(await listingsOf(full)).toHaveLength(5);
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

  it('a car whose sale fell through goes back on sale as it is; a paused car or a draft needs its photo', async () => {
    const seller = await newSeller();
    const id = await carOnSale(seller);
    expect((await setStatus(seller.client, id, 'pending')).error).toBeNull();
    // The photo goes while the sale is pending.
    const gone = await seller.client
      .from('listing_photos')
      .delete()
      .eq('listing_id', id)
      .select('id');
    expect(gone.data).toHaveLength(1);

    // pending → active publishes nothing new: no question about the photo.
    expect((await setStatus(seller.client, id, 'active')).data).toEqual([{ id }]);
    expect(await statusOf(id)).toBe('active');

    // paused → active is putting it on sale again, and needs one.
    expect((await setStatus(seller.client, id, 'paused')).error).toBeNull();
    const back = await setStatus(seller.client, id, 'active');
    expect(back.error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('paused');
    // (draft → active without a photo: "needs a photo" above. Both without the badge: the test after it.)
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

describe('a member’s photos', () => {
  it('close up when one is removed, as a dealership’s do, so a new one always goes last', async () => {
    const seller = await newSeller();
    const id = await addCar(seller);
    const paths = (n: number) => Array.from({ length: n }, () => `${id}/${randomUUID()}.jpg`);
    const places = async () =>
      (
        await seller.client
          .from('listing_photos')
          .select('id, position')
          .eq('listing_id', id)
          .order('position')
      ).data ?? [];
    expect(
      (await seller.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(3) }))
        .error,
    ).toBeNull();
    const [first, second, third] = (await places()).map((p) => p.id);
    const gone = await seller.client.from('listing_photos').delete().eq('id', first!).select('id');
    expect(gone.data).toHaveLength(1);
    expect(await places()).toEqual([
      { id: second, position: 0 },
      { id: third, position: 1 },
    ]);
    expect(
      (await seller.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(1) }))
        .error,
    ).toBeNull();
    const now = await places();
    expect(now.map((p) => p.position)).toEqual([0, 1, 2]);
    // The two that were there keep their places; the new one is the third.
    expect(now.slice(0, 2).map((p) => p.id)).toEqual([second, third]);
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

describe('where a car is', () => {
  it('is its city and nothing finer: cars from two ZIP codes of one city can’t be told apart', async () => {
    const seller = await newSeller();
    const price = 3_141_500;
    const here = await carOnSale(seller, { p_price_cents: price });
    const acrossTown = await carOnSale(seller, { p_price_cents: price, p_postal_code: '84121' });
    /** What a visitor can read about a car's place, and how far the Marketplace says it is. */
    const shown = async (id: string) => {
      const { data: listing } = await anon()
        .from('listings')
        .select('city, region, location')
        .eq('id', id)
        .single();
      const { data: found, error } = await anon().rpc('search_listings', {
        p_lat: 40.76,
        p_lng: -111.89,
        p_price_min_cents: price,
        p_price_max_cents: price,
      });
      expect(error).toBeNull();
      return { ...listing, distance: found?.find((r) => r.listing_id === id)?.distance_m };
    };
    const place = await shown(here);
    expect(place).toMatchObject({ city: 'Salt Lake City', region: 'UT' });
    expect(await shown(acrossTown)).toEqual(place);
    // In town: within ten miles of its middle.
    expect(place.distance).toBeLessThan(16_000);

    // A car moved to another city is there, and no longer near this one.
    const moved = { p_price_cents: price, p_postal_code: otherZip.code };
    expect((await edit(seller, here, moved)).error).toBeNull();
    const there = await shown(here);
    expect(there.location).not.toEqual(place.location);
    expect(there.distance).toBeUndefined();
  });

  it('can be paused and taken down even if the ZIP code table no longer has its city', async () => {
    const town = { code: '99999', city: 'Goneville', region: 'UT', lat: 40.5, lng: -111.5 };
    expect((await admin.from('postal_codes').insert(town)).error).toBeNull();
    let id: string;
    try {
      id = await carOnSale(await newSeller(), { p_postal_code: town.code });
    } finally {
      await admin.from('postal_codes').delete().eq('code', town.code);
    }
    const place = async () =>
      (await admin.from('listings').select('status, location').eq('id', id).single()).data!;
    const { location } = await place();
    expect((await setStatus(admin, id, 'paused')).error).toBeNull();
    expect(await place()).toEqual({ status: 'paused', location });
    const { error } = await carza.client.rpc('admin_remove_listing', { p_listing_id: id });
    expect(error).toBeNull();
    expect(await place()).toEqual({ status: 'removed', location });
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

  it('a sold car listed again by writing the table still has final facts: the function changes nothing', async () => {
    const seller = await newSeller();
    const sold = await carOnSale(seller);
    expect((await setStatus(seller.client, sold, 'sold')).error).toBeNull();
    const { data: first } = await admin
      .from('listings')
      .select('vehicle_id')
      .eq('id', sold)
      .single();
    const again = await insertDirect(seller, { vehicle_id: first!.vehicle_id });
    expect(again.error).toBeNull();
    const id = again.data!.id;

    const { error } = await edit(seller, id, { p_mileage: 1, p_price_cents: 999_000 });
    expect(error?.code).toBe('P0001');
    expect(error?.message).toBe("This car's details can't be changed.");
    // All or nothing: the listing's own price did not change either.
    expect(
      (await admin.from('listings').select('price_cents').eq('id', id).single()).data?.price_cents,
    ).toBe(1_800_000);
    expect(
      (await admin.from('vehicles').select('mileage').eq('id', first!.vehicle_id).single()).data
        ?.mileage,
    ).toBe(58_000);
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
    expect(await phoneFor(seller.client, id)).toBe(PHONE);
    expect((await setStatus(seller.client, id, 'sold')).error).toBeNull();
    expect(await phoneFor(viewer.client, id)).toBeNull();
    // The seller ended the listing, so Carza forgot the number (see "is forgotten" below).
    expect(await phoneFor(seller.client, id)).toBeNull();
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

  it('must look like a phone number, with at least seven digits', async () => {
    const seller = await newSeller();
    const notPhones = ['call me', '.......', '(12) 34-56'];
    for (const phone of notPhones)
      expect((await create(seller, { p_phone: phone })).error?.code, phone).toBe('23514');
    expect(await listingsOf(seller)).toEqual([]);
    const id = await addCar(seller);
    for (const phone of notPhones)
      expect((await edit(seller, id, { p_phone: phone })).error?.code, phone).toBe('23514');
    expect(
      (await seller.client.from('listing_private_locations').select('phone').eq('listing_id', id))
        .data,
    ).toEqual([{ phone: null }]);
  });

  it('is forgotten when the seller marks the car sold or removes it, and kept when Carza takes it down', async () => {
    const seller = await newSeller();
    const [sold, removed, draft, takenDown] = await Promise.all([
      carOnSale(seller, { p_phone: PHONE }),
      carOnSale(seller, { p_phone: PHONE }),
      addCar(seller, { p_phone: PHONE }),
      carOnSale(seller, { p_phone: PHONE }),
    ]);
    // A sold or removed car's private details are no longer the seller's to read, so this looks past RLS.
    const stored = async (id: string) =>
      (
        await admin
          .from('listing_private_locations')
          .select('postal_code, phone')
          .eq('listing_id', id)
          .single()
      ).data;

    expect((await setStatus(seller.client, sold, 'sold')).error).toBeNull();
    expect((await setStatus(seller.client, removed, 'removed')).error).toBeNull();
    expect((await setStatus(seller.client, draft, 'removed')).error).toBeNull();
    for (const id of [sold, removed, draft])
      expect(await stored(id), id).toEqual({ postal_code: ZIP, phone: null });

    // Only a Carza admin takes a car down.
    const refused = await member.client.rpc('admin_remove_listing', { p_listing_id: takenDown });
    expect(refused.error?.code).toBe('42501');
    expect(await statusOf(takenDown)).toBe('active');
    expect(
      (await carza.client.rpc('admin_remove_listing', { p_listing_id: takenDown })).error,
    ).toBeNull();
    expect(await statusOf(takenDown)).toBe('removed');
    expect(await stored(takenDown)).toEqual({ postal_code: ZIP, phone: PHONE });
  });

  // Which member was shown which car's number is in a private table the API does not reach. What can
  // be seen from outside is where the allowance runs out: 20 different cars a day per member.
  it('counts each car once a day, and after 20 different cars answers nothing rather than an error, however fast they are asked for; the seller is never limited', async () => {
    // 21 cars on sale with a number, from five sellers (five cars at most each).
    const sellers = await Promise.all(Array.from({ length: 5 }, () => newSeller('plphones')));
    const ids = await Promise.all(
      Array.from({ length: 21 }, (_, n) => carOnSale(sellers[n % 5]!, { p_phone: PHONE })),
    );
    const day = () => new Date().toISOString().slice(0, 10);
    // The day starts again at midnight UTC. A run that crosses it is made once more with a new viewer:
    // the second cannot cross it too.
    for (let again = false; ; again = true) {
      const started = day();
      // A viewer who sells a car of their own, too.
      const viewer = await newSeller('plcounter');
      const own = await carOnSale(viewer, { p_phone: PHONE });

      // The first car three times, then 19 others: 20 different cars, which all fit only if the
      // repeats counted once.
      const firstCar: (string | null)[] = [];
      for (let n = 0; n < 3; n++) firstCar.push(await phoneFor(viewer.client, ids[0]!));
      const others: (string | null)[] = [];
      for (const id of ids.slice(1, 20)) others.push(await phoneFor(viewer.client, id));
      const twentyFirst = await phoneFor(viewer.client, ids[20]!);
      const shownAgain = [
        await phoneFor(viewer.client, ids[0]!),
        await phoneFor(viewer.client, ids[19]!),
      ];
      const ownNumber = await phoneFor(viewer.client, own);
      const twentyFirstsSeller = await phoneFor(sellers[0]!.client, ids[20]!);
      // Another member has been shown 15 cars' numbers, then asks for the six others at the same
      // moment: five fit and one doesn't, as when asking in turn. (The function takes a lock per
      // member so that requests overlapping inside the database can't all find 15 on record. Over
      // HTTP they seldom overlap, so this shows a burst is counted right, not that the lock is there.)
      const hurried = await createUser('plburst');
      for (const id of ids.slice(0, 15)) await phoneFor(hurried.client, id);
      const burst = await Promise.all(ids.slice(15).map((id) => phoneFor(hurried.client, id)));
      if (day() !== started && !again) continue;

      expect(firstCar).toEqual([PHONE, PHONE, PHONE]);
      expect(others).toEqual(Array.from({ length: 19 }, () => PHONE));
      expect(twentyFirst).toBeNull();
      // Cars already shown today are still shown.
      expect(shownAgain).toEqual([PHONE, PHONE]);
      // The seller is never counted out of their own number: not the viewer with theirs, nor the
      // seller of the car the viewer was refused.
      expect(ownNumber).toBe(PHONE);
      expect(twentyFirstsSeller).toBe(PHONE);
      expect(burst.filter((phone) => phone === PHONE)).toHaveLength(5);
      expect(burst.filter((phone) => phone === null)).toHaveLength(1);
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
