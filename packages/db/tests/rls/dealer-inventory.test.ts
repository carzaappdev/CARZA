import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDealerInventory, getDealerPerformance, getDealerStockNumbers } from '../../src';
import {
  addMember,
  admin,
  anon,
  catalogIds,
  cleanup,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// Dealer inventory: two approved dealerships (A and B) that must never see or touch each other's cars,
// sales, views or history; paused and sold listings; one sale per car, which only the owner or an
// admin can undo; one car per VIN.

let ownerA: TestUser;
let staffA: TestUser;
let staffB: TestUser;
let buyer: TestUser;
let buyer2: TestUser;
let dealerA: string;
let dealerB: string;
let makeId: number;
let modelId: number;

beforeAll(async () => {
  [ownerA, staffA, staffB, buyer, buyer2] = await Promise.all([
    createUser('invowner'),
    createUser('invstaffa'),
    createUser('invstaffb'),
    createUser('invbuyer'),
    createUser('invbuyer2'),
  ]);
  dealerA = await createDealership(ownerA);
  dealerB = await createDealership(staffB);
  await addMember(dealerA, staffA, 'staff');
  ({ makeId, modelId } = await catalogIds());
});
afterAll(cleanup);

const car = (overrides: Record<string, unknown> = {}) => ({
  p_dealership_id: dealerA,
  p_year: 2024,
  p_make_id: makeId,
  p_model_id: modelId,
  p_mileage: 6140,
  p_price_cents: 21_990_000,
  p_condition: 'used' as const,
  p_publish: true,
  p_stock_number: `R${randomUUID().slice(0, 6).toUpperCase()}`,
  ...overrides,
});

const addCar = async (as: TestUser, overrides: Record<string, unknown> = {}) => {
  const { data, error } = await as.client.rpc('create_dealer_listing', car(overrides));
  if (error || !data) throw error ?? new Error('create_dealer_listing failed');
  return data;
};

/** A VIN nobody has: 17 characters, none of them I, O or Q. */
const newVin = () => randomUUID().replaceAll('-', '').slice(0, 17).toUpperCase();

const statusOf = async (id: string) =>
  (await admin.from('listings').select('status').eq('id', id).single()).data?.status;

const sell = (as: TestUser, listingId: string, extra: Record<string, unknown> = {}) =>
  as.client.rpc('record_listing_sale', {
    p_listing_id: listingId,
    p_source: 'carza',
    p_amount_cents: 21_000_000,
    ...extra,
  });

const searchIds = async () =>
  (
    (
      await anon().rpc('search_listings', {
        p_lat: 30.27,
        p_lng: -97.74,
        p_radius_miles: 5,
        p_limit: 48,
        p_sort: 'newest',
      })
    ).data ?? []
  ).map((r) => r.listing_id);

describe('adding and editing cars', () => {
  it('staff add a car as a draft or straight on sale, with its vehicle', async () => {
    const draft = await addCar(staffA, {
      p_publish: false,
      p_trim_level: ' SV P530 ',
      p_vin: null,
    });
    const live = await addCar(staffA);
    expect(await statusOf(draft)).toBe('draft');
    expect(await statusOf(live)).toBe('active');
    const { data } = await staffA.client
      .from('listings')
      .select(
        'price_cents, vehicle:vehicles!listings_vehicle_id_fkey ( year, mileage, trim_level )',
      )
      .eq('id', draft)
      .single();
    expect(data).toEqual({
      price_cents: 21_990_000,
      vehicle: { year: 2024, mileage: 6140, trim_level: 'SV P530' },
    });
    // The draft is not public; the live one is.
    const pub = await anon().from('listings').select('id').in('id', [draft, live]);
    expect(pub.data?.map((r) => r.id)).toEqual([live]);
  });

  it('refuses bad details: nothing half-made is left behind', async () => {
    const before = await admin
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .eq('owner_dealership_id', dealerA);
    // A price below the minimum fails on the listing, after the vehicle row was written.
    const cheap = await staffA.client.rpc('create_dealer_listing', car({ p_price_cents: 1 }));
    expect(cheap.error?.code).toBe('23514');
    const badVin = await staffA.client.rpc('create_dealer_listing', car({ p_vin: 'NOT-A-VIN' }));
    expect(badVin.error?.code).toBe('23514');
    const after = await admin
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .eq('owner_dealership_id', dealerA);
    expect(after.count).toBe(before.count);
  });

  it('keeps stock numbers unique within a dealership', async () => {
    const stock = `DUP${randomUUID().slice(0, 4).toUpperCase()}`;
    await addCar(staffA, { p_stock_number: stock });
    const again = await staffA.client.rpc('create_dealer_listing', car({ p_stock_number: stock }));
    expect(again.error?.code).toBe('23505');
    // Another dealership can use the same number.
    await expect(
      addCar(staffB, { p_dealership_id: dealerB, p_stock_number: stock }),
    ).resolves.toBeTruthy();
  });

  it('has one car per VIN at a time, and names the one that has it', async () => {
    const vin = newVin();
    const stock = `VIN${randomUUID().slice(0, 4).toUpperCase()}`;
    const first = await addCar(staffA, { p_vin: vin, p_stock_number: stock });
    const again = (p_vin: string) => staffA.client.rpc('create_dealer_listing', car({ p_vin }));
    const refused = await again(vin.toLowerCase());
    expect(refused.error?.code).toBe('P0001');
    expect(refused.error?.message).toMatch(
      new RegExp(`^That VIN is already on your 2024 .+ \\(stock ${stock}\\)\\.$`),
    );
    // The first car is saved again with its own VIN; another car can't be given it.
    const edit = (id: string, p_vin: string) => {
      const { p_dealership_id: _d, p_publish: _p, ...details } = car({ p_vin });
      return staffA.client.rpc('update_dealer_listing', { p_listing_id: id, ...details });
    };
    expect((await edit(first, vin)).error).toBeNull();
    const second = await addCar(staffA, { p_vin: newVin() });
    expect((await edit(second, vin)).error?.message).toMatch(/^That VIN is already on your /);
    // Another dealership's inventory is its own: it can have the car, and learns nothing about A's.
    await expect(addCar(staffB, { p_dealership_id: dealerB, p_vin: vin })).resolves.toBeTruthy();
    const probe = await staffB.client.rpc('create_dealer_listing', car({ p_vin: vin }));
    expect(probe.error?.code).toBe('42501');
    // A car that sold can come back to the lot, as a car of its own. Its old sale can't be undone then:
    // that would make two of it.
    await sell(staffA, first);
    const back = await again(vin);
    expect(back.error).toBeNull();
    const undo = () => ownerA.client.rpc('undo_listing_sale', { p_listing_id: first });
    expect((await undo()).error?.message).toMatch(/^That VIN is already on your /);
    expect(await statusOf(first)).toBe('sold');
    await ownerA.client.from('listings').update({ status: 'removed' }).eq('id', back.data!);
    expect((await undo()).error).toBeNull();
  });

  it('lets one of two people add the same car at the same moment', async () => {
    const vin = newVin();
    const results = await Promise.all(
      [staffA, ownerA, staffA].map((as) =>
        as.client.rpc('create_dealer_listing', car({ p_vin: vin })),
      ),
    );
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    for (const r of results.filter((r) => r.error)) expect(r.error?.code).toBe('P0001');
  });

  it('saves an edit to the car and its listing together', async () => {
    const id = await addCar(staffA);
    const { p_dealership_id: _d, p_publish: _p, ...details } = car();
    const { error } = await staffA.client.rpc('update_dealer_listing', {
      p_listing_id: id,
      ...details,
      p_mileage: 7000,
      p_price_cents: 21_490_000,
      p_description: 'One owner. Full service history.',
    });
    expect(error).toBeNull();
    const { data } = await anon()
      .from('listings')
      .select('price_cents, description, vehicle:vehicles!listings_vehicle_id_fkey ( mileage )')
      .eq('id', id)
      .single();
    expect(data).toEqual({
      price_cents: 21_490_000,
      description: 'One owner. Full service history.',
      vehicle: { mileage: 7000 },
    });
  });

  it('has the exotic makes dealers need', async () => {
    const { data } = await anon()
      .from('vehicle_models')
      .select('name, make:vehicle_makes!inner ( name )')
      .eq('make.name', 'Ferrari')
      .eq('name', 'SF90 Stradale');
    expect(data).toHaveLength(1);
  });
});

describe('Dealer A and Dealer B', () => {
  let listingA: string;

  beforeAll(async () => {
    listingA = await addCar(staffA);
  });

  it("B's staff cannot add a car to A's inventory", async () => {
    const { error } = await staffB.client.rpc('create_dealer_listing', car());
    expect(error?.code).toBe('42501');
  });

  it("B's staff cannot edit, pause, sell or delete A's car", async () => {
    const { p_dealership_id: _d, p_publish: _p, ...details } = car();
    const edit = await staffB.client.rpc('update_dealer_listing', {
      p_listing_id: listingA,
      ...details,
      p_price_cents: 100,
    });
    expect(edit.error?.code).toBe('P0002');
    const pause = await staffB.client
      .from('listings')
      .update({ status: 'paused' })
      .eq('id', listingA)
      .select();
    expect(pause.data).toEqual([]);
    expect((await sell(staffB, listingA)).error?.code).toBe('P0002');
    const del = await staffB.client.from('listings').delete().eq('id', listingA).select();
    expect(del.data).toEqual([]);
    expect(await statusOf(listingA)).toBe('active');
    expect(
      (await admin.from('listings').select('price_cents').eq('id', listingA).single()).data
        ?.price_cents,
    ).toBe(21_990_000);
  });

  it("B's staff cannot add or reorder A's photos", async () => {
    const add = await staffB.client.rpc('add_listing_photos', {
      p_listing_id: listingA,
      p_paths: [`${listingA}/${randomUUID()}.jpg`],
    });
    expect(add.error?.code).toBe('P0002');
    const reorder = await staffB.client.rpc('reorder_listing_photos', {
      p_listing_id: listingA,
      p_photo_ids: [],
    });
    // Nothing of A's is visible to B, so "every photo exactly once" is an empty list: a no-op.
    expect(reorder.error).toBeNull();
    const upload = await staffB.client.rpc('reserve_upload', {
      p_bucket: 'listing-photos',
      p_target_id: listingA,
      p_content_type: 'image/jpeg',
    });
    expect(upload.error?.code).toBe('42501');
  });

  it("B's staff cannot read A's sales, views or history", async () => {
    const sold = await addCar(staffA);
    await buyer.client.rpc('record_listing_view', { p_listing_id: sold });
    expect((await sell(staffA, sold)).error).toBeNull();

    for (const outsider of [staffB, buyer]) {
      expect(
        (await outsider.client.from('listing_sales').select('listing_id').eq('listing_id', sold))
          .data,
      ).toEqual([]);
      expect(
        (
          await outsider.client
            .from('listing_views_daily')
            .select('listing_id')
            .eq('listing_id', sold)
        ).data,
      ).toEqual([]);
      expect(
        (
          await outsider.client
            .from('dealership_audit_log')
            .select('id')
            .eq('dealership_id', dealerA)
        ).data,
      ).toEqual([]);
      const views = await outsider.client.rpc('dealer_listing_views', {
        p_dealership_id: dealerA,
      });
      expect(views.error?.code).toBe('P0002');
    }
    expect((await anon().from('listing_sales').select('listing_id').limit(1)).error?.code).toBe(
      '42501',
    );
    // A's own staff see all three.
    expect(
      (await staffA.client.from('listing_sales').select('listing_id').eq('listing_id', sold)).data,
    ).toHaveLength(1);
    expect(
      (await staffA.client.from('listing_views_daily').select('views').eq('listing_id', sold)).data,
    ).toEqual([{ views: 1 }]);
  });
});

describe('pausing', () => {
  it('takes a car off the Marketplace and brings it back, losing nothing', async () => {
    const id = await addCar(staffA);
    expect(await searchIds()).toContain(id);

    const paused = await staffA.client
      .from('listings')
      .update({ status: 'paused' })
      .eq('id', id)
      .select('id');
    expect(paused.data).toHaveLength(1);
    // Gone for the public: not in search, not readable, not contactable.
    expect(await searchIds()).not.toContain(id);
    expect((await anon().from('listings').select('id').eq('id', id)).data).toEqual([]);
    expect((await buyer.client.from('listings').select('id').eq('id', id)).data).toEqual([]);
    const message = await buyer.client.rpc('start_conversation', {
      p_listing_id: id,
      p_body: 'Still available?',
    });
    expect(message.error?.code).toBe('P0002');
    const drive = await buyer.client.rpc('request_test_drive', {
      p_listing_id: id,
      p_proposed_times: [new Date(Date.now() + 48 * 3600_000).toISOString()],
    });
    expect(drive.error?.code).toBe('P0002');
    // Still the dealer's, still editable.
    expect((await staffA.client.from('listings').select('status').eq('id', id)).data).toEqual([
      { status: 'paused' },
    ]);

    await staffA.client.from('listings').update({ status: 'active' }).eq('id', id);
    expect(await searchIds()).toContain(id);
    expect((await anon().from('listings').select('id').eq('id', id)).data).toHaveLength(1);
  });

  it('cancels open test drives on the car, and tells the buyer', async () => {
    const id = await addCar(staffA);
    const { data: driveId } = await buyer2.client.rpc('request_test_drive', {
      p_listing_id: id,
      p_proposed_times: [new Date(Date.now() + 48 * 3600_000).toISOString()],
    });
    await staffA.client.from('listings').update({ status: 'paused' }).eq('id', id);
    const { data } = await buyer2.client
      .from('test_drive_requests')
      .select('status')
      .eq('id', driveId!)
      .single();
    expect(data?.status).toBe('cancelled');
  });

  it('cannot be used to get back to a draft, or to un-sell a car', async () => {
    const id = await addCar(staffA);
    await staffA.client.from('listings').update({ status: 'paused' }).eq('id', id);
    const toDraft = await staffA.client.from('listings').update({ status: 'draft' }).eq('id', id);
    expect(toDraft.error?.code).toBe('P0001');
    expect((await sell(staffA, id)).error).toBeNull();
    for (const status of ['paused', 'active'] as const) {
      const back = await staffA.client.from('listings').update({ status }).eq('id', id);
      expect(back.error?.code).toBe('P0001');
    }
    expect(await statusOf(id)).toBe('sold');
  });
});

describe('deleting a car that has been on sale', () => {
  const remove = (as: TestUser, id: string) =>
    as.client.from('listings').update({ status: 'removed' }).eq('id', id).select('id');

  it('is for the owner and admins: it is gone for everyone, for good', async () => {
    const stock = `DEL${randomUUID().slice(0, 4).toUpperCase()}`;
    const id = await addCar(staffA, { p_stock_number: stock });
    expect((await remove(staffA, id)).error?.code).toBe('42501');
    expect((await remove(staffB, id)).data).toEqual([]);
    expect(await statusOf(id)).toBe('active');

    expect((await remove(ownerA, id)).data).toEqual([{ id }]);
    expect(await searchIds()).not.toContain(id);
    expect((await anon().from('listings').select('id').eq('id', id)).data).toEqual([]);
    for (const status of ['active', 'paused', 'draft'] as const) {
      const back = await ownerA.client.from('listings').update({ status }).eq('id', id);
      expect(back.error?.code).toBe('P0001');
    }
    // Its stock number is free again, for the next car.
    await expect(addCar(staffA, { p_stock_number: stock })).resolves.toBeTruthy();
  });
});

describe('recording a sale', () => {
  it('keeps where it sold, for how much and when, and moves the car to sold', async () => {
    const onCarza = await addCar(staffA);
    const elsewhere = await addCar(staffA);
    // Yesterday afternoon, say: a sale can be dated back to about when the car was added, no further.
    const when = new Date(Date.now() - 20 * 3600_000).toISOString();
    expect((await sell(staffA, onCarza, { p_amount_cents: 44_900_000 })).error).toBeNull();
    expect(
      (
        await sell(ownerA, elsewhere, {
          p_source: 'elsewhere',
          p_amount_cents: 21_800_000,
          p_sold_at: when,
          p_note: ' Trade sale ',
        })
      ).error,
    ).toBeNull();

    const { data } = await staffA.client
      .from('listing_sales')
      .select('listing_id, source, amount_cents, sold_at, note, recorded_by')
      .in('listing_id', [onCarza, elsewhere]);
    const byId = new Map(data?.map((r) => [r.listing_id, r]));
    expect(byId.get(onCarza)).toMatchObject({
      source: 'carza',
      amount_cents: 44_900_000,
      recorded_by: staffA.id,
    });
    expect(byId.get(elsewhere)).toMatchObject({
      source: 'elsewhere',
      amount_cents: 21_800_000,
      note: 'Trade sale',
      recorded_by: ownerA.id,
    });
    expect(new Date(byId.get(elsewhere)!.sold_at).toISOString()).toBe(when);

    // Sold: out of search, kept on record (the dealer's Past list), and frozen.
    expect(await statusOf(onCarza)).toBe('sold');
    expect(await searchIds()).not.toContain(onCarza);
    const past = await staffA.client
      .from('listings')
      .select('id, status')
      .in('id', [onCarza, elsewhere]);
    expect(past.data).toHaveLength(2);
    const edit = await staffA.client
      .from('listings')
      .update({ price_cents: 100 })
      .eq('id', onCarza);
    expect(edit.error?.code).toBe('P0001');
    const del = await staffA.client.from('listings').delete().eq('id', onCarza).select();
    expect(del.data).toEqual([]);
  });

  it('can only happen once, however many times it is pressed', async () => {
    const id = await addCar(staffA);
    expect((await sell(staffA, id)).error).toBeNull();
    const again = await sell(ownerA, id, { p_source: 'elsewhere', p_amount_cents: 100_000 });
    expect(again.error?.code).toBe('P0001');
    expect(again.error?.message).toMatch(/already been recorded/);
    const { data } = await staffA.client
      .from('listing_sales')
      .select('source, amount_cents')
      .eq('listing_id', id);
    expect(data).toEqual([{ source: 'carza', amount_cents: 21_000_000 }]);
  });

  it('records exactly one sale when two people sell the same car at the same moment', async () => {
    const id = await addCar(staffA);
    const results = await Promise.all([
      sell(staffA, id, { p_amount_cents: 20_000_000 }),
      sell(ownerA, id, { p_source: 'elsewhere', p_amount_cents: 19_000_000 }),
      sell(staffA, id, { p_amount_cents: 18_000_000 }),
    ]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    for (const failed of results.filter((r) => r.error)) expect(failed.error?.code).toBe('P0001');
    const { data } = await staffA.client
      .from('listing_sales')
      .select('listing_id')
      .eq('listing_id', id);
    expect(data).toHaveLength(1);
    const log = await staffA.client
      .from('dealership_audit_log')
      .select('id')
      .eq('entity_id', id)
      .eq('action', 'sale.recorded');
    expect(log.data).toHaveLength(1);
  });

  it('is the only way a dealer listing becomes sold', async () => {
    const id = await addCar(staffA);
    const direct = await staffA.client.from('listings').update({ status: 'sold' }).eq('id', id);
    expect(direct.error?.message).toMatch(/Record the sale/);
    expect(await statusOf(id)).toBe('active');
    // And nobody can write the sales table around the function.
    for (const writer of [staffA, ownerA]) {
      const insert = await writer.client.from('listing_sales').insert({
        listing_id: id,
        dealership_id: dealerA,
        source: 'carza',
        amount_cents: 100_000,
      });
      expect(insert.error?.code).toBe('42501');
    }
    await sell(staffA, id);
    const rewrite = await ownerA.client
      .from('listing_sales')
      .update({ amount_cents: 1 })
      .eq('listing_id', id);
    expect(rewrite.error?.code).toBe('42501');
    const undo = await ownerA.client.from('listing_sales').delete().eq('listing_id', id);
    expect(undo.error?.code).toBe('42501');
  });

  it('can be undone by the owner or an admin: the car is paused, and the record keeps both', async () => {
    const id = await addCar(staffA);
    await sell(staffA, id, { p_source: 'elsewhere', p_amount_cents: 20_000_000 });
    const undo = (as: TestUser) => as.client.rpc('undo_listing_sale', { p_listing_id: id });
    // Not staff, not another dealership, not a buyer; and nothing happened.
    expect((await undo(staffA)).error?.code).toBe('42501');
    expect((await undo(staffB)).error?.code).toBe('P0002');
    expect((await undo(buyer)).error?.code).toBe('P0002');
    expect((await anon().rpc('undo_listing_sale', { p_listing_id: id })).error?.code).toBe('42501');
    expect(await statusOf(id)).toBe('sold');

    expect((await undo(ownerA)).error).toBeNull();
    const { data } = await ownerA.client
      .from('listings')
      .select('status, sold_at, sale:listing_sales ( amount_cents )')
      .eq('id', id)
      .single();
    expect(data).toEqual({ status: 'paused', sold_at: null, sale: null });
    expect((await undo(ownerA)).error?.code).toBe('P0001'); // nothing left to undo

    // Back on sale, and sold for real this time.
    await staffA.client.from('listings').update({ status: 'active' }).eq('id', id);
    expect(await searchIds()).toContain(id);
    expect((await sell(staffA, id)).error).toBeNull();
    const log = await staffA.client
      .from('dealership_audit_log')
      .select('action, detail, actor_id')
      .eq('entity_id', id)
      .like('action', 'sale.%')
      .order('id');
    expect(log.data).toEqual([
      { action: 'sale.recorded', detail: 'Sold elsewhere · $200,000', actor_id: staffA.id },
      { action: 'sale.undone', detail: 'Was: sold elsewhere · $200,000', actor_id: ownerA.id },
      { action: 'sale.recorded', detail: 'Sold on CARZA · $210,000', actor_id: staffA.id },
    ]);
  });

  it('needs a sensible amount and date, and a car that is actually listed', async () => {
    const id = await addCar(staffA);
    expect((await sell(staffA, id, { p_amount_cents: 0 })).error?.code).toBe('22023');
    const future = new Date(Date.now() + 5 * 24 * 3600_000).toISOString();
    expect((await sell(staffA, id, { p_sold_at: future })).error?.code).toBe('22023');
    const draft = await addCar(staffA, { p_publish: false });
    expect((await sell(staffA, draft)).error?.code).toBe('P0001');
    expect(await statusOf(id)).toBe('active');
  });

  it('is closed to a suspended dealership', async () => {
    const o = await createUser('invsuspended');
    const d = await createDealership(o);
    const { listingId } = await createListing(o, { dealershipId: d });
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', d);
    expect((await sell(o, listingId)).error?.code).toBe('P0002');
    const pause = await o.client
      .from('listings')
      .update({ status: 'paused' })
      .eq('id', listingId)
      .select();
    expect(pause.data).toEqual([]);
  });
});

describe('a long inventory', () => {
  it('is read whole, though the API hands over a thousand rows at a time', async () => {
    const owner = await createUser('invlong');
    const dealer = await createDealership(owner);
    // Added in one go, so they share a moment: what keeps them in order is their id.
    const cars = Array.from({ length: 1001 }, () => ({ id: randomUUID(), vehicle: randomUUID() }));
    const vehicles = await admin.from('vehicles').insert(
      cars.map((c) => ({
        id: c.vehicle,
        owner_dealership_id: dealer,
        year: 2020,
        make_id: makeId,
        model_id: modelId,
        mileage: 100,
      })),
    );
    expect(vehicles.error).toBeNull();
    const listings = await admin.from('listings').insert(
      cars.map((c, i) => ({
        id: c.id,
        vehicle_id: c.vehicle,
        seller_dealership_id: dealer,
        status: 'draft' as const,
        price_cents: 1_500_000,
        stock_number: `LONG-${i}`,
        // What a dealer's car really gets is its dealership's place.
        location: 'POINT(-97.7431 30.2672)',
        city: 'Testville',
        region: 'TX',
      })),
    );
    expect(listings.error).toBeNull();
    const last = cars.map((c) => c.id).sort()[1000]!;
    const seen = await admin
      .from('listing_views_daily')
      .insert({ listing_id: last, day: new Date().toISOString().slice(0, 10), views: 7 });
    expect(seen.error).toBeNull();

    const inventory = await getDealerInventory(owner.client, dealer);
    expect(new Set(inventory.map((c) => c.id)).size).toBe(1001);
    expect(inventory.find((c) => c.id === last)?.views).toBe(7);
    expect(new Set(await getDealerStockNumbers(owner.client, dealer)).size).toBe(1001);
    const performance = await getDealerPerformance(owner.client, dealer);
    expect(performance.find((c) => c.id === last)?.views30d).toBe(7);

    // Someone else's staff gets none of it.
    expect(await getDealerStockNumbers(staffB.client, dealer)).toEqual([]);
    await expect(getDealerInventory(staffB.client, dealer)).rejects.toMatchObject({
      code: 'P0002',
    });
  });
});

describe('listing views', () => {
  const total = async (listingId: string) => {
    const { data } = await staffA.client.rpc('dealer_listing_views', { p_dealership_id: dealerA });
    return data?.find((r) => r.listing_id === listingId)?.views;
  };

  it('count each member once a day, and never the dealer', async () => {
    const id = await addCar(staffA);
    expect(await total(id)).toBe(0);

    await buyer.client.rpc('record_listing_view', { p_listing_id: id });
    await buyer.client.rpc('record_listing_view', { p_listing_id: id });
    expect(await total(id)).toBe(1);
    await buyer2.client.rpc('record_listing_view', { p_listing_id: id });
    expect(await total(id)).toBe(2);

    for (const own of [staffA, ownerA])
      await own.client.rpc('record_listing_view', { p_listing_id: id });
    const asAnon = await anon().rpc('record_listing_view', { p_listing_id: id });
    expect(asAnon.error?.code).toBe('42501');
    expect(await total(id)).toBe(2);
  });

  // A visitor is a hash the server makes of their network address (apps/web/src/lib/sender-hash.ts).
  it('count people without an account once a day for each address, and only when the server says so', async () => {
    const id = await addCar(staffA);
    const [home, cafe] = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')];
    const visit = (p_listing_id: string, p_visitor: string) =>
      admin.rpc('record_listing_visit', { p_listing_id, p_visitor });

    expect((await visit(id, home)).error).toBeNull();
    await visit(id, home);
    expect(await total(id)).toBe(1);
    await visit(id, cafe);
    expect(await total(id)).toBe(2);
    // A member on that same network is counted as the member they are.
    await buyer.client.rpc('record_listing_view', { p_listing_id: id });
    expect(await total(id)).toBe(3);

    // Not an address itself, or anything else that isn't a hash.
    expect((await visit(id, '203.0.113.7')).error?.code).toBe('23514');
    // Nobody can call it from a browser, whoever they say they are.
    for (const caller of [anon(), buyer.client, staffA.client]) {
      const asked = await caller.rpc('record_listing_visit', {
        p_listing_id: id,
        p_visitor: randomBytes(32).toString('hex'),
      });
      expect(asked.error?.code).toBe('42501');
    }
    expect(await total(id)).toBe(3);

    // Only a car that is on sale counts.
    const paused = await addCar(staffA);
    await staffA.client.from('listings').update({ status: 'paused' }).eq('id', paused);
    await visit(paused, home);
    expect(await total(paused)).toBe(0);
  });

  it('do not count while a car is paused, or for a draft', async () => {
    const id = await addCar(staffA);
    const draft = await addCar(staffA, { p_publish: false });
    await staffA.client.from('listings').update({ status: 'paused' }).eq('id', id);
    await buyer.client.rpc('record_listing_view', { p_listing_id: id });
    await buyer.client.rpc('record_listing_view', { p_listing_id: draft });
    expect(await total(id)).toBe(0);
    expect(await total(draft)).toBe(0);
  });

  it('cannot be written directly', async () => {
    const id = await addCar(staffA);
    for (const writer of [buyer, staffA]) {
      const insert = await writer.client
        .from('listing_views_daily')
        .insert({ listing_id: id, day: '2026-01-01', views: 1000 });
      expect(insert.error?.code).toBe('42501');
    }
  });
});

describe('photos', () => {
  const paths = (listingId: string, n: number) =>
    Array.from({ length: n }, () => `${listingId}/${randomUUID()}.jpg`);
  const order = async (listingId: string) =>
    (
      await anon()
        .from('listing_photos')
        .select('id, position')
        .eq('listing_id', listingId)
        .order('position')
    ).data ?? [];

  it('are added after the ones already there, and the first is the cover', async () => {
    const id = await addCar(staffA);
    await staffA.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(id, 3) });
    await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(id, 2),
      p_widths: [1600, 1200],
      p_heights: [1200, 1600],
    });
    const photos = await order(id);
    expect(photos.map((p) => p.position)).toEqual([0, 1, 2, 3, 4]);

    // Make the last photo the cover.
    const ids = photos.map((p) => p.id);
    const next = [ids[4]!, ...ids.slice(0, 4)];
    const { error } = await staffA.client.rpc('reorder_listing_photos', {
      p_listing_id: id,
      p_photo_ids: next,
    });
    expect(error).toBeNull();
    expect((await order(id)).map((p) => p.id)).toEqual(next);
  });

  it('are each added once', async () => {
    const id = await addCar(staffA);
    const [path] = paths(id, 1);
    const add = async (p_paths: string[]) =>
      (await staffA.client.rpc('add_listing_photos', { p_listing_id: id, p_paths })).error?.code;
    expect(await add([path!, path!])).toBe('23505');
    expect(await add([path!])).toBeUndefined();
    expect(await add([path!])).toBe('23505');
    expect(await order(id)).toHaveLength(1);
  });

  it('must be reordered as a whole set, with no strangers in it', async () => {
    const id = await addCar(staffA);
    const other = await addCar(staffA);
    await staffA.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(id, 2) });
    await staffA.client.rpc('add_listing_photos', {
      p_listing_id: other,
      p_paths: paths(other, 1),
    });
    const [a, b] = (await order(id)).map((p) => p.id);
    const [foreign] = (await order(other)).map((p) => p.id);
    for (const bad of [[a!], [a!, a!], [a!, foreign!], [a!, b!, foreign!]]) {
      const { error } = await staffA.client.rpc('reorder_listing_photos', {
        p_listing_id: id,
        p_photo_ids: bad,
      });
      expect(error?.code, JSON.stringify(bad)).toBe('22023');
    }
  });

  it('stop at thirty a car, and must sit in the car’s own folder', async () => {
    const id = await addCar(staffA);
    const other = await addCar(staffA);
    await staffA.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(id, 28) });
    const over = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(id, 3),
    });
    expect(over.error?.message).toMatch(/up to 30 photos/);
    const wrongFolder = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(other, 1),
    });
    expect(wrongFolder.error?.code).toBe('23514');
    expect(await order(id)).toHaveLength(28);
  });

  // The app removes a photo by deleting its row. The ones after it move up, so that thirty means
  // thirty photos: a car at the limit takes a new photo as soon as one has gone.
  const remove = (as: TestUser, photoId: string) =>
    as.client.from('listing_photos').delete().eq('id', photoId).select('id');

  /** What the dealership's record says happened to a car's photos, oldest first. */
  const photoLog = async (listingId: string) =>
    (
      await staffA.client
        .from('dealership_audit_log')
        .select('action')
        .eq('entity_id', listingId)
        .like('action', 'listing.photos_%')
        .order('id')
    ).data?.map((r) => r.action);

  it('close up when one is removed, in the order they were in, and that is not a new order', async () => {
    const id = await addCar(staffA);
    const added = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(id, 5),
    });
    expect(added.error).toBeNull();
    const before = (await order(id)).map((p) => p.id);
    // One from the middle and the cover, in one go.
    const gone = await staffA.client
      .from('listing_photos')
      .delete()
      .in('id', [before[0]!, before[2]!])
      .select('id');
    expect(gone.data).toHaveLength(2);
    const after = await order(id);
    expect(after.map((p) => p.id)).toEqual([before[1], before[3], before[4]]);
    expect(after.map((p) => p.position)).toEqual([0, 1, 2]);

    expect(await photoLog(id)).toEqual(['listing.photos_added', 'listing.photos_removed']);

    // Putting them in another order still is one, and is written down.
    const [a, b, c] = after.map((p) => p.id);
    const swapped = await staffA.client.rpc('reorder_listing_photos', {
      p_listing_id: id,
      p_photo_ids: [b!, a!, c!],
    });
    expect(swapped.error).toBeNull();
    expect((await order(id)).map((p) => p.id)).toEqual([b, a, c]);
    expect(await photoLog(id)).toEqual([
      'listing.photos_added',
      'listing.photos_removed',
      'listing.photos_reordered',
    ]);
  });

  it('can be replaced on a car that has thirty', async () => {
    const id = await addCar(staffA);
    const thirty = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(id, 30),
    });
    expect(thirty.error).toBeNull();
    const before = (await order(id)).map((p) => p.id);
    expect(before).toHaveLength(30);
    expect((await remove(staffA, before[11]!)).data).toHaveLength(1);

    const [replacement] = paths(id, 1);
    const added = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: [replacement!],
    });
    expect(added.error).toBeNull();
    const after = await order(id);
    expect(after.map((p) => p.position)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    // The new photo goes last; the others keep their order.
    expect(after.slice(0, 29).map((p) => p.id)).toEqual(before.filter((_, i) => i !== 11));
    // And thirty is still the limit.
    const over = await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: paths(id, 1),
    });
    expect(over.error?.message).toMatch(/up to 30 photos/);
  });

  it('go with a draft that is deleted, leaving nothing behind', async () => {
    const id = await addCar(staffA, { p_publish: false });
    await staffA.client.rpc('add_listing_photos', { p_listing_id: id, p_paths: paths(id, 3) });
    const gone = await staffA.client.from('listings').delete().eq('id', id).select('id');
    expect(gone.error).toBeNull();
    expect(gone.data).toEqual([{ id }]);
    expect((await admin.from('listing_photos').select('id').eq('listing_id', id)).data).toEqual([]);
  });
});

describe('the record of what happened to a car', () => {
  it('has every step, in order, for the dealership’s own staff', async () => {
    const id = await addCar(staffA, { p_publish: false });
    await staffA.client.from('listings').update({ status: 'active' }).eq('id', id);
    await staffA.client.from('listings').update({ price_cents: 21_490_000 }).eq('id', id);
    await staffA.client
      .from('vehicles')
      .update({ mileage: 6500 })
      .eq('owner_dealership_id', dealerA);
    await staffA.client.rpc('add_listing_photos', {
      p_listing_id: id,
      p_paths: [`${id}/${randomUUID()}.jpg`, `${id}/${randomUUID()}.jpg`],
    });
    await ownerA.client.from('listings').update({ status: 'paused' }).eq('id', id);
    await ownerA.client.from('listings').update({ status: 'active' }).eq('id', id);
    await sell(staffA, id, { p_source: 'elsewhere', p_amount_cents: 21_000_000 });

    const { data } = await staffA.client
      .from('dealership_audit_log')
      .select('action, summary, detail, actor_id, actor_kind')
      .eq('entity_id', id)
      .order('id');
    expect(data?.map((r) => r.action)).toEqual([
      'listing.created',
      'listing.published',
      'listing.price_changed',
      'listing.details_changed',
      'listing.photos_added',
      'listing.paused',
      'listing.resumed',
      'sale.recorded',
    ]);
    const row = (action: string) => data?.find((r) => r.action === action);
    expect(row('listing.price_changed')?.detail).toMatch(/\$219,900 → \$214,900$/);
    expect(row('listing.photos_added')?.detail).toMatch(/· 2 photos$/);
    expect(row('listing.paused')).toMatchObject({ actor_id: ownerA.id, actor_kind: 'member' });
    expect(row('sale.recorded')).toMatchObject({
      detail: 'Sold elsewhere · $210,000',
      actor_id: staffA.id,
    });
    expect(row('sale.recorded')?.summary).toMatch(/^2024 .* marked sold$/);
  });

  it('notes a removal by Carza as Carza’s', async () => {
    const id = await addCar(staffA);
    const carza = await createUser('invcarza');
    await admin.from('profiles').update({ role: 'admin' }).eq('id', carza.id);
    await carza.client.rpc('admin_remove_listing', { p_listing_id: id });
    const { data } = await staffA.client
      .from('dealership_audit_log')
      .select('action, actor_kind')
      .eq('entity_id', id)
      .eq('action', 'listing.removed');
    expect(data).toEqual([{ action: 'listing.removed', actor_kind: 'carza' }]);
  });
});
