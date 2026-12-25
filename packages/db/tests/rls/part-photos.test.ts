import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createPartsShop,
  createServiceShop,
  createUser,
  setPartsShop,
  uploadViaReservation,
  type TestUser,
} from './helpers';

// Sellers' photos on parts: an approved parts business adds up to 4 photos to a part it has a price
// on. The photos belong to that price: they are seen exactly when it is, and go when it goes. Anyone
// on the shop's team adds, orders and removes them; Carza removes one, and nothing else. Every test
// makes its own shop; the people below only ever look or try.

type Client = TestUser['client'];
type Shop = { id: string; website: string };

let carza: TestUser;
/** Signed in, and a member of no business. */
let member: TestUser;
/** Another approved and listed parts shop, with a price on its first part. */
let rivalOwner: TestUser;
let rival: Shop;
let rivalPart: number;

/** Every part in the catalog a shop can price: all but what Carza sells itself. */
let catalog: { id: number; brand: string; name: string }[] = [];
const handedOut = new Map<string, number>();
/** A catalog part this shop has not been given before in this file. */
const freshPart = (shop: string) => {
  const n = handedOut.get(shop) ?? 0;
  handedOut.set(shop, n + 1);
  const part = catalog[n];
  if (!part) throw new Error('The catalog has run out of parts for this shop.');
  return part.id;
};
const titleOf = (part: number) => {
  const found = catalog.find((p) => p.id === part);
  if (!found) throw new Error(`No catalog part ${part}`);
  return `${found.brand} ${found.name}`;
};

const uploaded: string[] = [];
const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/**
 * Files in a shop's folder of part-photos, put there as the database owner. (How a file really
 * arrives, through an upload slot, is `upload slots` and `the files` below.)
 */
const files = async (
  shop: string,
  n: number,
  ext: keyof typeof TYPES = 'jpg',
  bucket = 'part-photos',
) => {
  const paths = Array.from({ length: n }, () => `${shop}/${randomUUID()}.${ext}`);
  for (const path of paths) {
    const { error } = await admin.storage
      .from(bucket)
      .upload(path, new Blob([new Uint8Array([1, 2, 3])], { type: TYPES[ext] }), {
        contentType: TYPES[ext],
      });
    if (error) throw error;
    if (bucket === 'part-photos') uploaded.push(path);
  }
  return paths;
};
const exists = async (path: string) => (await admin.storage.from('part-photos').exists(path)).data;
const listed = async (as: Client, shop: string) =>
  ((await as.storage.from('part-photos').list(shop)).data ?? []).map((f) => `${shop}/${f.name}`);

beforeAll(async () => {
  [carza, member, rivalOwner] = await Promise.all([
    createCarzaAdmin('ppcarza'),
    createUser('ppmember'),
    createUser('pprival'),
  ]);
  rival = await createPartsShop(rivalOwner);
  // The catalog is seeded by a migration and is never empty.
  const { data, error } = await admin
    .from('parts')
    .select('id, brand, name')
    .is('carza_price_cents', null)
    .order('id');
  if (error) throw error;
  catalog = data;
  rivalPart = await price(rivalOwner.client, rival);
});
afterAll(async () => {
  for (let i = 0; i < uploaded.length; i += 50)
    await admin.storage.from('part-photos').remove(uploaded.slice(i, i + 50));
  await cleanup();
});

/** A parts shop of its own with an owner, an admin and a member of staff; approved and listed by default. */
const newShop = async (state: { status?: 'verified' | 'pending'; paused?: boolean } = {}) => {
  const [owner, shopAdmin, staff] = await Promise.all([
    createUser('ppowner'),
    createUser('ppadmin'),
    createUser('ppstaff'),
  ]);
  const shop = await createPartsShop(owner, state);
  await Promise.all([addMember(shop.id, shopAdmin, 'admin'), addMember(shop.id, staff, 'staff')]);
  return { ...shop, owner, shopAdmin, staff };
};

/** `as` puts the shop's price on a part it has not priced yet; answers with the part. */
async function price(as: Client, shop: Shop) {
  const part = freshPart(shop.id);
  const { error } = await as.from('part_offers').insert({
    dealership_id: shop.id,
    part_id: part,
    price_cents: 12_999,
    url: `${shop.website}/p/${part}`,
  });
  if (error) throw error;
  return part;
}
/** The same, written as the database owner: for a shop whose own team may not price anything. */
async function priceFor(shop: Shop) {
  const part = freshPart(shop.id);
  const { error } = await admin.from('part_offers').insert({
    dealership_id: shop.id,
    part_id: part,
    price_cents: 12_999,
    url: `${shop.website}/p/${part}`,
  });
  if (error) throw error;
  return part;
}

const add = (as: Client, shop: string, part: number, paths: string[]) =>
  as.rpc('add_part_offer_photos', { p_dealership_id: shop, p_part_id: part, p_paths: paths });
const reorder = (as: Client, shop: string, part: number, ids: number[]) =>
  as.rpc('reorder_part_offer_photos', {
    p_dealership_id: shop,
    p_part_id: part,
    p_photo_ids: ids,
  });

/** Deletes one photo directly, answering with the ids of the rows that went. */
const remove = async (as: Client, photo: number) =>
  ((await as.from('part_offer_photos').delete().eq('id', photo).select('id')).data ?? []).map(
    (r) => r.id,
  );

/** A price's photos as the table holds them, in the order members see (read past RLS). */
const stored = async (shop: string, part: number) => {
  const { data, error } = await admin
    .from('part_offer_photos')
    .select('id, storage_path, position')
    .eq('dealership_id', shop)
    .eq('part_id', part)
    .order('position')
    .order('id');
  if (error) throw error;
  return data;
};
/** The photos of a shop's price that `as` can see, in order. */
const seen = async (as: Client, shop: string, part: number) =>
  (
    (
      await as
        .from('part_offer_photos')
        .select('storage_path')
        .eq('dealership_id', shop)
        .eq('part_id', part)
        .order('position')
        .order('id')
    ).data ?? []
  ).map((r) => r.storage_path);

/** Photos put on a price as the database owner, for arranging: answers with their rows. */
const given = async (shop: string, part: number, n: number) => {
  const paths = await files(shop, n);
  const { error } = await admin.from('part_offer_photos').insert(
    paths.map((storage_path, position) => ({
      dealership_id: shop,
      part_id: part,
      storage_path,
      position,
    })),
  );
  if (error) throw error;
  return stored(shop, part);
};

describe('adding photos', () => {
  it('anyone on the team of an approved shop adds them to a part it has a price on, in the order picked', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const first = await files(shop.id, 2);
    const second = await files(shop.id, 1, 'png');
    const third = await files(shop.id, 1, 'webp');

    expect((await add(shop.staff.client, shop.id, part, first)).error).toBeNull();
    expect((await add(shop.shopAdmin.client, shop.id, part, second)).error).toBeNull();
    expect((await add(shop.owner.client, shop.id, part, third)).error).toBeNull();

    expect((await stored(shop.id, part)).map((r) => [r.storage_path, r.position])).toEqual([
      [first[0], 0],
      [first[1], 1],
      [second[0], 2],
      [third[0], 3],
    ]);
  });

  it('a paused shop gets its photos ready, as it does its prices', async () => {
    const shop = await newShop({ paused: true });
    const part = await price(shop.owner.client, shop);
    const paths = await files(shop.id, 1);
    expect((await add(shop.staff.client, shop.id, part, paths)).error).toBeNull();
    expect(await stored(shop.id, part)).toHaveLength(1);
  });

  it('a part takes 4 photos: more are refused whole, at once or one by one', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const five = await files(shop.id, 5);

    const atOnce = await add(shop.owner.client, shop.id, part, five);
    expect(atOnce.error?.code).toBe('22023');
    expect((await add(shop.owner.client, shop.id, part, [])).error?.code).toBe('22023');
    expect(await stored(shop.id, part)).toEqual([]);

    expect((await add(shop.owner.client, shop.id, part, five.slice(0, 3))).error).toBeNull();
    const twoMore = await add(shop.owner.client, shop.id, part, five.slice(3));
    expect(twoMore.error?.code).toBe('CZ409');
    expect(twoMore.error?.message).toBe('A part can have up to 4 photos.');
    expect(await stored(shop.id, part)).toHaveLength(3);

    expect((await add(shop.staff.client, shop.id, part, [five[3]!])).error).toBeNull();
    expect((await add(shop.staff.client, shop.id, part, [five[4]!])).error?.code).toBe('CZ409');
    expect((await stored(shop.id, part)).map((r) => r.storage_path)).toEqual(five.slice(0, 4));
  });

  it('two people adding at the same moment cannot take a part past 4', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [mine, theirs] = await Promise.all([files(shop.id, 3), files(shop.id, 3)]);
    const results = await Promise.all([
      add(shop.owner.client, shop.id, part, mine),
      add(shop.staff.client, shop.id, part, theirs),
    ]);
    expect(results.map((r) => r.error?.code ?? 'added').sort()).toEqual(['CZ409', 'added']);
    const rows = await stored(shop.id, part);
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2]);
    expect([mine, theirs]).toContainEqual(rows.map((r) => r.storage_path));
  });

  it('the cap is per part: a shop’s other parts have 4 of their own', async () => {
    const shop = await newShop();
    const [a, b] = [await price(shop.owner.client, shop), await price(shop.owner.client, shop)];
    expect((await add(shop.owner.client, shop.id, a, await files(shop.id, 4))).error).toBeNull();
    expect((await add(shop.owner.client, shop.id, b, await files(shop.id, 4))).error).toBeNull();
    expect(await stored(shop.id, a)).toHaveLength(4);
    expect(await stored(shop.id, b)).toHaveLength(4);
  });

  it('nothing is added to a part the shop has no price on', async () => {
    const shop = await newShop();
    const unpriced = freshPart(shop.id);
    const paths = await files(shop.id, 1);
    const { error } = await add(shop.owner.client, shop.id, unpriced, paths);
    expect(error?.code).toBe('P0002');
    expect(error?.message).toBe('Set a price on this part first.');
    // Another shop's price on the part is not this shop's.
    expect((await add(shop.owner.client, shop.id, rivalPart, paths)).error?.code).toBe('P0002');
    expect(await stored(shop.id, unpriced)).toEqual([]);
    expect(await stored(shop.id, rivalPart)).toEqual([]);
  });

  it('only a file that is in the business’s own folder of part-photos, and only once', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const other = await price(shop.owner.client, shop);
    const [mine] = await files(shop.id, 1);
    const [theirs] = await files(rival.id, 1);
    // A real file with the right name, in another bucket.
    const [elsewhere] = await files(shop.id, 1, 'jpg', 'post-photos');
    await admin.storage.from('post-photos').remove([elsewhere!]);

    for (const [what, paths, code] of [
      ['a file that was never uploaded', [`${shop.id}/${randomUUID()}.jpg`], '22023'],
      ['a file in another bucket', [elsewhere!], '22023'],
      // The same answer as for a file that isn't there: nothing is learned about another folder.
      ['another shop’s file', [theirs!], '22023'],
      ['a good file next to a missing one', [mine!, `${shop.id}/${randomUUID()}.jpg`], '22023'],
      ['a path that is not a file’s', [`${shop.id}/`], '22023'],
      ['the same file twice', [mine!, mine!], '23505'],
    ] as const) {
      expect((await add(shop.owner.client, shop.id, part, [...paths])).error?.code, what).toBe(
        code,
      );
    }
    expect(await stored(shop.id, part)).toEqual([]);
    // The table itself holds a photo to its business's folder, whoever writes the row.
    const written = await admin
      .from('part_offer_photos')
      .insert({ dealership_id: shop.id, part_id: part, storage_path: theirs!, position: 0 });
    expect(written.error?.code).toBe('23514');

    // Once on a part, a file is not another part's photo, nor that part's again.
    expect((await add(shop.owner.client, shop.id, part, [mine!])).error).toBeNull();
    expect((await add(shop.owner.client, shop.id, other, [mine!])).error?.code).toBe('23505');
    expect((await add(shop.owner.client, shop.id, part, [mine!])).error?.code).toBe('23505');
    expect(await stored(shop.id, other)).toEqual([]);
    expect(await stored(shop.id, part)).toHaveLength(1);
  });

  it('is not for a member, another shop, a visitor, or a shop Carza has not approved', async () => {
    const [shop, pending, suspended] = await Promise.all([
      newShop(),
      newShop({ status: 'pending' }),
      newShop(),
    ]);
    const part = await price(shop.owner.client, shop);
    const paths = await files(shop.id, 1);
    for (const [who, as] of [
      ['a member', member.client],
      ['another shop’s owner', rivalOwner.client],
      ['Carza', carza.client],
      ['a visitor', anon()],
    ] as const) {
      expect((await add(as, shop.id, part, paths)).error?.code, who).toBe('42501');
    }
    expect(await stored(shop.id, part)).toEqual([]);

    // A shop that waits for Carza, and one Carza has suspended: prices written for them here, since
    // their own teams cannot write one either.
    const waiting = await priceFor(pending);
    const stopped = await price(suspended.owner.client, suspended);
    await setPartsShop(suspended.id, 'suspended');
    for (const [who, s, part] of [
      ['pending', pending, waiting],
      ['suspended', suspended, stopped],
    ] as const) {
      const mine = await files(s.id, 1);
      for (const as of [s.owner, s.shopAdmin, s.staff])
        expect((await add(as.client, s.id, part, mine)).error?.code, who).toBe('42501');
      expect(await stored(s.id, part)).toEqual([]);
    }
  });

  it('nobody writes a row directly: not the shop’s owner, not Carza', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [first] = await given(shop.id, part, 1);
    const [path] = await files(shop.id, 1);
    for (const as of [shop.owner, carza]) {
      const inserted = await as.client
        .from('part_offer_photos')
        .insert({ dealership_id: shop.id, part_id: part, storage_path: path!, position: 1 });
      expect(inserted.error?.code).toBe('42501');
      const moved = await as.client
        .from('part_offer_photos')
        .update({ position: 3 })
        .eq('id', first!.id);
      expect(moved.error?.code).toBe('42501');
      const repointed = await as.client
        .from('part_offer_photos')
        .update({ storage_path: path! })
        .eq('id', first!.id);
      expect(repointed.error?.code).toBe('42501');
    }
    expect(await stored(shop.id, part)).toEqual([first]);
  });
});

describe('putting them in order', () => {
  it('anyone on the team gives the whole list, first to last', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a, b, c] = await given(shop.id, part, 3);

    expect(
      (await reorder(shop.staff.client, shop.id, part, [c!.id, a!.id, b!.id])).error,
    ).toBeNull();
    expect((await stored(shop.id, part)).map((r) => [r.id, r.position])).toEqual([
      [c!.id, 0],
      [a!.id, 1],
      [b!.id, 2],
    ]);
    expect(
      (await reorder(shop.owner.client, shop.id, part, [b!.id, c!.id, a!.id])).error,
    ).toBeNull();
    expect((await stored(shop.id, part)).map((r) => r.id)).toEqual([b!.id, c!.id, a!.id]);
  });

  it('a list that is not exactly the part’s photos changes nothing', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const other = await price(shop.owner.client, shop);
    const [a, b, c] = await given(shop.id, part, 3);
    const [onOther] = await given(shop.id, other, 1);
    const [theirs] = await given(rival.id, rivalPart, 1);
    const before = await stored(shop.id, part);

    for (const [what, ids] of [
      ['one missing', [b!.id, a!.id]],
      ['one twice', [a!.id, a!.id, b!.id]],
      ['one twice, over the count', [a!.id, b!.id, c!.id, a!.id]],
      ['a photo of the shop’s other part', [a!.id, b!.id, onOther!.id]],
      ['a photo of another shop’s', [a!.id, b!.id, theirs!.id]],
      ['a photo that is not there', [a!.id, b!.id, 2_000_000_000]],
      ['nothing', []],
    ] as const) {
      const { error } = await reorder(shop.owner.client, shop.id, part, [...ids]);
      expect(error?.code, what).toBe('22023');
      expect(error?.message, what).toBe('The photos changed. Reload and try again.');
    }
    expect(await stored(shop.id, part)).toEqual(before);
    await admin.from('part_offer_photos').delete().eq('id', theirs!.id);
  });

  it('is not for anyone outside the team, and needs the price', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a, b] = await given(shop.id, part, 2);
    for (const [who, as] of [
      ['a member', member.client],
      ['another shop’s owner', rivalOwner.client],
      ['Carza', carza.client],
      ['a visitor', anon()],
    ] as const) {
      expect((await reorder(as, shop.id, part, [b!.id, a!.id])).error?.code, who).toBe('42501');
    }
    expect((await stored(shop.id, part)).map((r) => r.id)).toEqual([a!.id, b!.id]);
    expect(
      (await reorder(shop.owner.client, shop.id, freshPart(shop.id), [a!.id, b!.id])).error?.code,
    ).toBe('P0002');
  });
});

describe('who sees them', () => {
  it('everyone sees a listed shop’s photos, alone and with the price they belong to', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const rows = await given(shop.id, part, 2);
    const paths = rows.map((r) => r.storage_path);
    for (const [who, as] of [
      ['a visitor', anon()],
      ['a member', member.client],
      ['another shop’s owner', rivalOwner.client],
      ['the shop’s staff', shop.staff.client],
      ['Carza', carza.client],
    ] as const) {
      expect(await seen(as, shop.id, part), who).toEqual(paths);
      // The way the app reads them: under the price.
      const { data, error } = await as
        .from('part_offers')
        .select('part_id, photos:part_offer_photos ( id, storage_path, position )')
        .eq('dealership_id', shop.id)
        .eq('part_id', part)
        .single();
      expect(error, who).toBeNull();
      expect(data?.photos.map((p) => p.storage_path).sort(), who).toEqual([...paths].sort());
    }
  });

  it('they leave with the price: a paused, a suspended, or a shop whose website Carza has not reviewed', async () => {
    const hide = [
      ['paused', (s: Shop) => setPartsShop(s.id, 'verified', true)],
      ['suspended', (s: Shop) => setPartsShop(s.id, 'suspended')],
      [
        'website not reviewed',
        async (s: Shop) => {
          const { error } = await admin
            .from('parts_shops')
            .update({ website: null })
            .eq('dealership_id', s.id);
          if (error) throw error;
        },
      ],
    ] as const;
    for (const [state, apply] of hide) {
      const shop = await newShop();
      const part = await price(shop.owner.client, shop);
      const paths = (await given(shop.id, part, 2)).map((r) => r.storage_path);
      expect(await seen(anon(), shop.id, part), state).toEqual(paths);
      await apply(shop);

      for (const [who, as] of [
        ['a visitor', anon()],
        ['a member', member.client],
        ['another shop’s owner', rivalOwner.client],
      ] as const) {
        expect(await seen(as, shop.id, part), `${state}: ${who}`).toEqual([]);
      }
      // Its own team and Carza still see them, as they do the price.
      for (const [who, as] of [
        ['owner', shop.owner.client],
        ['staff', shop.staff.client],
        ['Carza', carza.client],
      ] as const) {
        expect(await seen(as, shop.id, part), `${state}: ${who}`).toEqual(paths);
      }
    }
  });

  it('and come back with it', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const paths = (await given(shop.id, part, 1)).map((r) => r.storage_path);
    await setPartsShop(shop.id, 'verified', true);
    expect(await seen(anon(), shop.id, part)).toEqual([]);
    await setPartsShop(shop.id, 'verified', false);
    expect(await seen(anon(), shop.id, part)).toEqual(paths);
  });
});

describe('removing', () => {
  it('anyone on the team removes one; the rest keep their order and the place is free again', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a, b, c, d] = await given(shop.id, part, 4);

    expect(await remove(shop.staff.client, b!.id)).toEqual([b!.id]);
    expect(await remove(shop.shopAdmin.client, a!.id)).toEqual([a!.id]);
    expect((await stored(shop.id, part)).map((r) => r.id)).toEqual([c!.id, d!.id]);

    // Two places are free, and what is added goes after the last one.
    const more = await files(shop.id, 3);
    expect((await add(shop.owner.client, shop.id, part, more)).error?.code).toBe('CZ409');
    expect((await add(shop.owner.client, shop.id, part, more.slice(0, 2))).error).toBeNull();
    expect((await stored(shop.id, part)).map((r) => r.storage_path)).toEqual([
      c!.storage_path,
      d!.storage_path,
      more[0],
      more[1],
    ]);
  });

  it('is not for a member, another shop or a visitor', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a] = await given(shop.id, part, 1);
    for (const [who, as] of [
      ['a member', member.client],
      ['another shop’s owner', rivalOwner.client],
      ['a visitor', anon()],
    ] as const) {
      expect(await remove(as, a!.id), who).toEqual([]);
    }
    expect(await stored(shop.id, part)).toEqual([a]);
  });

  it('a suspended shop’s team removes nothing', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a] = await given(shop.id, part, 1);
    await setPartsShop(shop.id, 'suspended');
    for (const as of [shop.owner, shop.shopAdmin, shop.staff])
      expect(await remove(as.client, a!.id)).toEqual([]);
    expect(await stored(shop.id, part)).toEqual([a]);
  });

  it('Carza removes one photo, whatever the shop’s state, and nothing else of the shop goes', async () => {
    for (const state of ['listed', 'paused', 'suspended'] as const) {
      const shop = await newShop();
      const part = await price(shop.owner.client, shop);
      const [a, b] = await given(shop.id, part, 2);
      if (state === 'paused') await setPartsShop(shop.id, 'verified', true);
      if (state === 'suspended') await setPartsShop(shop.id, 'suspended');

      expect(await remove(carza.client, a!.id), state).toEqual([a!.id]);
      expect(await stored(shop.id, part), state).toEqual([b]);
      const { data } = await admin
        .from('part_offers')
        .select('part_id')
        .eq('dealership_id', shop.id)
        .eq('part_id', part);
      expect(data, state).toHaveLength(1);
    }
  });

  it('a Carza admin on a business’s own team has the team’s rights there, and no more', async () => {
    const shop = await newShop();
    const insider = await createCarzaAdmin('ppinsider');
    await addMember(shop.id, insider, 'staff');
    const part = await price(shop.owner.client, shop);
    const [a, b] = await given(shop.id, part, 2);

    // As staff of an approved shop.
    expect(await remove(insider.client, a!.id)).toEqual([a!.id]);
    // Suspended: the team removes nothing, and being a Carza admin does not get round that.
    await setPartsShop(shop.id, 'suspended');
    expect(await remove(insider.client, b!.id)).toEqual([]);
    expect(await stored(shop.id, part)).toEqual([b]);
    // Another admin, who is not on the team, does.
    expect(await remove(carza.client, b!.id)).toEqual([b!.id]);
  });

  it('photos go with their price, removed by the team or by Carza', async () => {
    const shop = await newShop();
    const [mine, theirs] = [
      await price(shop.owner.client, shop),
      await price(shop.owner.client, shop),
    ];
    await given(shop.id, mine, 2);
    await given(shop.id, theirs, 3);

    const byTeam = await shop.staff.client
      .from('part_offers')
      .delete()
      .eq('dealership_id', shop.id)
      .eq('part_id', mine)
      .select('part_id');
    expect(byTeam.data).toHaveLength(1);
    expect(await stored(shop.id, mine)).toEqual([]);
    expect(await stored(shop.id, theirs)).toHaveLength(3);

    const byCarza = await carza.client
      .from('part_offers')
      .delete()
      .eq('dealership_id', shop.id)
      .eq('part_id', theirs)
      .select('part_id');
    expect(byCarza.data).toHaveLength(1);
    expect(await stored(shop.id, theirs)).toEqual([]);
  });
});

describe('the record and the allowance', () => {
  const record = async (as: TestUser, shop: string) =>
    (
      await as.client
        .from('dealership_audit_log')
        .select('action, entity_type, entity_id, actor_id, actor_kind, summary, detail, data')
        .eq('dealership_id', shop)
        .like('action', 'part_offer.photo%')
        .order('id')
    ).data ?? [];
  const offerId = async (shop: string, part: number) => {
    const { data, error } = await admin
      .from('part_offers')
      .select('id')
      .eq('dealership_id', shop)
      .eq('part_id', part)
      .single();
    if (error) throw error;
    return data.id;
  };

  it('one line per change, readable by the shop’s team: added, reordered, removed, removed by Carza', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const offer = await offerId(shop.id, part);
    const title = titleOf(part);
    const about = { entity_type: 'part_offer', entity_id: offer };

    await add(shop.owner.client, shop.id, part, await files(shop.id, 2));
    await add(shop.staff.client, shop.id, part, await files(shop.id, 1));
    const [a, b, c] = await stored(shop.id, part);
    await reorder(shop.shopAdmin.client, shop.id, part, [c!.id, a!.id, b!.id]);
    await remove(shop.staff.client, a!.id);
    await remove(carza.client, b!.id);

    expect(await record(shop.staff, shop.id)).toEqual([
      {
        ...about,
        action: 'part_offer.photos_added',
        actor_id: shop.owner.id,
        actor_kind: 'member',
        summary: `Photos added for ${title}`,
        detail: '2 photos',
        data: { part_id: part, photos: 2 },
      },
      {
        ...about,
        action: 'part_offer.photos_added',
        actor_id: shop.staff.id,
        actor_kind: 'member',
        summary: `Photos added for ${title}`,
        detail: '1 photo',
        data: { part_id: part, photos: 1 },
      },
      {
        ...about,
        action: 'part_offer.photos_reordered',
        actor_id: shop.shopAdmin.id,
        actor_kind: 'member',
        summary: `Photos reordered for ${title}`,
        detail: null,
        data: { part_id: part },
      },
      {
        ...about,
        action: 'part_offer.photo_removed',
        actor_id: shop.staff.id,
        actor_kind: 'member',
        summary: `Photo removed for ${title}`,
        detail: null,
        data: { part_id: part, storage_path: a!.storage_path },
      },
      {
        ...about,
        action: 'part_offer.photo_removed',
        // Carza's own account is never put where the business can read it.
        actor_id: null,
        actor_kind: 'carza',
        summary: `Photo removed by Carza for ${title}`,
        detail: null,
        data: { part_id: part, storage_path: b!.storage_path },
      },
    ]);
    // Not for people outside the team.
    expect(await record(member, shop.id)).toEqual([]);
    expect(await record(rivalOwner, shop.id)).toEqual([]);
  });

  it('a change that fails leaves no line, and photos that go with their price leave none of their own', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    await add(shop.owner.client, shop.id, part, await files(shop.id, 4));
    await add(shop.owner.client, shop.id, part, await files(shop.id, 1));
    await add(shop.owner.client, shop.id, part, await files(rival.id, 1));
    await reorder(shop.owner.client, shop.id, part, [1]);
    await remove(member.client, (await stored(shop.id, part))[0]!.id);
    expect((await record(shop.owner, shop.id)).map((r) => r.detail)).toEqual(['4 photos']);

    await shop.owner.client
      .from('part_offers')
      .delete()
      .eq('dealership_id', shop.id)
      .eq('part_id', part);
    expect(await stored(shop.id, part)).toEqual([]);
    expect((await record(shop.owner, shop.id)).map((r) => r.action)).toEqual([
      'part_offer.photos_added',
    ]);
  });

  // The counters themselves are in private.rate_limits, which the API does not reach. What can be seen
  // from outside is where the allowance runs out: 120 changes an hour per shop, whoever makes them.
  it('adding and ordering are counted per shop; a removal never is, and still works when the allowance is spent', async () => {
    const hour = () => Math.floor(Date.now() / 3_600_000);
    // The hourly window starts again on the hour. A run that crosses it has counted nothing, so it is
    // made once more with a new shop: the second cannot cross it too.
    for (let again = false; ; again = true) {
      const started = hour();
      const shop = await newShop();
      const part = await price(shop.owner.client, shop);
      expect(
        (await add(shop.owner.client, shop.id, part, await files(shop.id, 3))).error,
      ).toBeNull();
      const ids = (await stored(shop.id, part)).map((r) => r.id);
      expect(
        (await reorder(shop.staff.client, shop.id, part, [...ids].reverse())).error,
      ).toBeNull();
      expect(await remove(shop.owner.client, ids[0]!)).toEqual([ids[0]]);
      const rest = ids.slice(1);

      let fitted = 0;
      let refusal: string | undefined;
      while (fitted < 200) {
        const as = fitted % 2 ? shop.owner : shop.shopAdmin;
        const { error } = await reorder(
          as.client,
          shop.id,
          part,
          fitted % 2 ? rest : [...rest].reverse(),
        );
        if (error) {
          refusal = error.code;
          break;
        }
        fitted++;
      }
      if (hour() !== started && !again) continue;
      expect(refusal).toBe('CZ429');
      expect(fitted).toBe(118);
      expect(
        (await add(shop.owner.client, shop.id, part, await files(shop.id, 1))).error?.code,
      ).toBe('CZ429');

      // Out of allowance, the shop can still take a photo down.
      expect(await remove(shop.staff.client, rest[0]!)).toEqual([rest[0]]);
      expect((await stored(shop.id, part)).map((r) => r.id)).toEqual([rest[1]]);
      break;
    }
  }, 120_000);
});

describe('upload slots', () => {
  const slot = (as: Client, target: string, type: string) =>
    as.rpc('reserve_upload', {
      p_bucket: 'part-photos',
      p_target_id: target,
      p_content_type: type,
    });

  it('give anyone on an approved parts shop’s team a path in its folder, for an image', async () => {
    const shop = await newShop({ paused: true });
    for (const as of [shop.owner, shop.shopAdmin, shop.staff]) {
      for (const [type, ext] of [
        ['image/jpeg', 'jpg'],
        ['image/png', 'png'],
        ['image/webp', 'webp'],
      ] as const) {
        const { data, error } = await slot(as.client, shop.id, type);
        expect(error, type).toBeNull();
        expect(data).toMatch(new RegExp(`^${shop.id}/[0-9a-f-]{36}\\.${ext}$`));
      }
      for (const type of ['video/mp4', 'application/pdf', 'image/gif', 'image/svg+xml']) {
        const { error } = await slot(as.client, shop.id, type);
        expect(error?.code, type).toBe('22023');
        expect(error?.message, type).toBe('Unsupported file type');
      }
    }
  });

  it('are not for a member, another shop, Carza, a visitor, a service shop, or a shop Carza has not approved', async () => {
    const [shop, pending, suspended, serviceOwner] = await Promise.all([
      newShop(),
      newShop({ status: 'pending' }),
      newShop(),
      createUser('ppservice'),
    ]);
    const service = await createServiceShop(serviceOwner);
    await setPartsShop(suspended.id, 'suspended');
    for (const [who, as, target] of [
      ['a member', member.client, shop.id],
      ['another shop’s owner', rivalOwner.client, shop.id],
      ['Carza', carza.client, shop.id],
      ['a visitor', anon(), shop.id],
      ['a service shop’s owner', serviceOwner.client, service],
      ['a pending shop’s owner', pending.owner.client, pending.id],
      ['a suspended shop’s owner', suspended.owner.client, suspended.id],
      ['a suspended shop’s staff', suspended.staff.client, suspended.id],
    ] as const) {
      expect((await slot(as, target, 'image/jpeg')).error?.code, who).toBe('42501');
    }
  });
});

describe('the files', () => {
  it('arrive through a slot only, and the bucket takes images of up to 10 MB', async () => {
    const shop = await newShop();
    const bucket = await admin.storage.getBucket('part-photos');
    expect(bucket.data).toMatchObject({
      public: true,
      file_size_limit: 10_485_760,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
    });

    const viaSlot = await uploadViaReservation(shop.staff, 'part-photos', shop.id, png);
    expect(viaSlot.error).toBeNull();
    expect(await exists(viaSlot.path!)).toBe(true);
    const part = await price(shop.owner.client, shop);
    expect((await add(shop.staff.client, shop.id, part, [viaSlot.path!])).error).toBeNull();

    // No slot, no upload: not even into the shop's own folder.
    const direct = `${shop.id}/${randomUUID()}.png`;
    for (const as of [shop.owner, shop.staff, member, carza]) {
      const { error } = await as.client.storage
        .from('part-photos')
        .upload(direct, png, { contentType: 'image/png' });
      expect(error).not.toBeNull();
    }
    expect(await exists(direct)).toBe(false);

    // A slot is for an image: the bucket refuses anything else, whatever it is called.
    const signed = await admin.storage.from('part-photos').createSignedUploadUrl(direct);
    const pdf = new Blob([new Uint8Array([37, 80, 68, 70])], { type: 'application/pdf' });
    const wrongType = await shop.staff.client.storage
      .from('part-photos')
      .uploadToSignedUrl(direct, signed.data!.token, pdf, { contentType: 'application/pdf' });
    expect(wrongType.error).not.toBeNull();
    expect(await exists(direct)).toBe(false);
  });

  it('are listed by the shop’s team and Carza, and deleted by the team of an approved shop and by Carza', async () => {
    const shop = await newShop();
    const [a, b, c] = await files(shop.id, 3);

    for (const [who, as] of [
      ['a member', member],
      ['another shop’s owner', rivalOwner],
    ] as const) {
      expect(await listed(as.client, shop.id), who).toEqual([]);
      const removed = await as.client.storage.from('part-photos').remove([a!]);
      expect(removed.data ?? [], who).toEqual([]);
    }
    const visitor = await anon().storage.from('part-photos').remove([a!]);
    expect(visitor.data ?? []).toEqual([]);
    expect(await exists(a!)).toBe(true);

    for (const as of [shop.owner, shop.shopAdmin, shop.staff, carza])
      expect((await listed(as.client, shop.id)).sort()).toEqual([a!, b!, c!].sort());

    // The answer names the file by its whole path, which is how the app clears the copies of it.
    const gone = await shop.staff.client.storage.from('part-photos').remove([a!]);
    expect(gone.data?.map(({ name }) => name)).toEqual([a]);
    expect((await shop.owner.client.storage.from('part-photos').remove([b!])).data).toHaveLength(1);
    expect((await carza.client.storage.from('part-photos').remove([c!])).data).toHaveLength(1);
    for (const path of [a!, b!, c!]) expect(await exists(path)).toBe(false);
  });

  it('a file that is still a photo is not deleted through Storage: the photo comes off first', async () => {
    const shop = await newShop();
    const part = await price(shop.owner.client, shop);
    const [a, b] = await given(shop.id, part, 2);
    const both = [a!.storage_path, b!.storage_path];
    for (const as of [shop.owner, shop.staff, carza]) {
      expect((await as.client.storage.from('part-photos').remove(both)).data ?? []).toEqual([]);
    }
    for (const path of both) expect(await exists(path)).toBe(true);
    expect(await stored(shop.id, part)).toEqual([a, b]);

    // The row goes, which is on the business's record; then its file can.
    expect(await remove(shop.staff.client, a!.id)).toEqual([a!.id]);
    expect(
      (await shop.staff.client.storage.from('part-photos').remove(both)).data?.map((f) => f.name),
    ).toEqual([a!.storage_path]);
    expect(await remove(carza.client, b!.id)).toEqual([b!.id]);
    expect((await carza.client.storage.from('part-photos').remove(both)).data).toHaveLength(1);
    for (const path of both) expect(await exists(path)).toBe(false);
  });

  it('a suspended shop’s team sees its files and deletes none; Carza still does', async () => {
    const shop = await newShop();
    const [a] = await files(shop.id, 1);
    await setPartsShop(shop.id, 'suspended');
    for (const as of [shop.owner, shop.shopAdmin, shop.staff]) {
      expect(await listed(as.client, shop.id)).toEqual([a]);
      expect((await as.client.storage.from('part-photos').remove([a!])).data ?? []).toEqual([]);
    }
    expect(await exists(a!)).toBe(true);
    expect((await carza.client.storage.from('part-photos').remove([a!])).data).toHaveLength(1);
    expect(await exists(a!)).toBe(false);
  });

  it('a Carza admin on the team of a suspended shop deletes none of its files either', async () => {
    const shop = await newShop();
    const insider = await createCarzaAdmin('ppinsider2');
    await addMember(shop.id, insider, 'staff');
    const [a, b] = await files(shop.id, 2);

    // As staff of an approved shop.
    expect((await insider.client.storage.from('part-photos').remove([a!])).data).toHaveLength(1);
    await setPartsShop(shop.id, 'suspended');
    expect(await listed(insider.client, shop.id)).toEqual([b]);
    expect((await insider.client.storage.from('part-photos').remove([b!])).data ?? []).toEqual([]);
    expect(await exists(b!)).toBe(true);
    // Another shop's files are Carza's to remove, as any admin's.
    const [theirs] = await files(rival.id, 1);
    expect((await insider.client.storage.from('part-photos').remove([theirs!])).data).toHaveLength(
      1,
    );
  });
});
