import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

let creator: TestUser;
let member: TestUser;
let boss: TestUser;
let collectionId: string;
let vehicleId: string;

const photo = (owner: string) => `${owner}/${randomUUID()}.webp`;
const COLLECTION = 'id, owner_id, name, description, show_value, public_value_usd';
const VEHICLE = 'id, collection_id, name, year, show_value, public_value_usd, photo_front';

beforeAll(async () => {
  creator = await createUser('creator');
  member = await createUser('member');
  boss = await createUser('boss');
  await admin.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
});
afterAll(cleanup);

describe('Creator approval', () => {
  it('can only be granted by a Carza admin', async () => {
    const direct = await creator.client
      .from('profiles')
      .update({ creator_at: new Date().toISOString() } as never)
      .eq('id', creator.id);
    expect(direct.error?.code).toBe('42501');
    const self = await creator.client.rpc('set_creator', {
      p_user_id: creator.id,
      p_creator: true,
    });
    expect(self.error?.code).toBe('42501');
    expect(
      (await anon().rpc('set_creator', { p_user_id: creator.id, p_creator: true })).error,
    ).not.toBeNull();
    const { data: before } = await admin
      .from('profiles')
      .select('creator_at')
      .eq('id', creator.id)
      .single();
    expect(before!.creator_at).toBeNull();
  });

  it('keeps people who are not approved from making collections', async () => {
    const { error } = await creator.client.from('collections').insert({ name: 'Too early' });
    expect(error?.code).toBe('42501');
  });

  it('is public once granted, and approving again keeps the first date', async () => {
    const approve = () =>
      boss.client.rpc('set_creator', { p_user_id: creator.id, p_creator: true });
    expect((await approve()).error).toBeNull();
    const read = async () =>
      (await anon().from('profiles').select('creator_at').eq('id', creator.id).single()).data!
        .creator_at;
    const first = await read();
    expect(first).not.toBeNull();
    expect((await approve()).error).toBeNull();
    expect(await read()).toBe(first);
  });
});

describe('collections', () => {
  it('lets a Creator name a collection anything, with an optional value they keep hidden', async () => {
    const { data, error } = await creator.client
      .from('collections')
      .insert({ name: 'Weekend Toys', description: 'Loud ones.', value_usd: 4_500_000 })
      .select(COLLECTION)
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      owner_id: creator.id,
      name: 'Weekend Toys',
      show_value: false,
      public_value_usd: null,
    });
    collectionId = data!.id;
  });

  it('shows the collection to everyone, but never the hidden value', async () => {
    for (const client of [anon(), member.client, creator.client]) {
      const { data, error } = await client
        .from('collections')
        .select(COLLECTION)
        .eq('id', collectionId);
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data![0]!.public_value_usd).toBeNull();
      // Not by naming the column, not with `*`, and not by filtering or sorting on it.
      expect((await client.from('collections').select('value_usd' as never)).error?.code).toBe(
        '42501',
      );
      expect((await client.from('collections').select('*')).error?.code).toBe('42501');
      expect(
        (
          await client
            .from('collections')
            .select('id')
            .gt('value_usd' as never, 0)
        ).error?.code,
      ).toBe('42501');
      expect(
        (
          await client
            .from('collections')
            .select('id')
            .order('value_usd' as never)
        ).error?.code,
      ).toBe('42501');
    }
  });

  it('gives the entered value back to its owner only', async () => {
    const mine = await creator.client.rpc('my_collection_values', {
      p_collection_id: collectionId,
    });
    expect(mine.data).toEqual([{ vehicle_id: null, value_usd: 4_500_000, show_value: false }]);
    const theirs = await member.client.rpc('my_collection_values', {
      p_collection_id: collectionId,
    });
    expect(theirs.data).toEqual([]);
    expect(
      (await anon().rpc('my_collection_values', { p_collection_id: collectionId })).error,
    ).not.toBeNull();
  });

  it('closes the side doors to a hidden value', async () => {
    for (const client of [anon(), member.client, creator.client]) {
      // Reached through the owner's profile: by name, with `*`, or counted.
      for (const embed of ['collections(value_usd)', 'collections(*)', 'collections(count)']) {
        const { error } = await client
          .from('profiles')
          .select(`id, ${embed}` as never)
          .eq('id', creator.id);
        expect(error?.code, embed).toBe('42501');
      }
      // A count would answer "is it above a million?" without returning a row.
      for (const count of ['exact', 'planned', 'estimated'] as const) {
        const probe = await client
          .from('collections')
          .select('id', { count })
          .gt('value_usd' as never, 1_000_000);
        expect(probe.error?.code, count).toBe('42501');
        expect(probe.count).toBeNull();
      }
    }
    // A write that asks for every column back is refused whole: nothing is written either.
    const bare = await creator.client.from('collections').insert({ name: 'Bare' }).select();
    expect(bare.error?.code).toBe('42501');
    const edited = await creator.client
      .from('collections')
      .update({ name: 'Bare' })
      .eq('id', collectionId)
      .select();
    expect(edited.error?.code).toBe('42501');
    const upserted = await creator.client
      .from('collections')
      .upsert({ id: collectionId, name: 'Bare' });
    expect(upserted.error?.code).toBe('42501');
    // The public copy can't be written directly (it's a generated column): it only ever follows the
    // owner's switch.
    const forged = await creator.client
      .from('collections')
      .update({ public_value_usd: 5 } as never)
      .eq('id', collectionId);
    expect(forged.error?.code).toBe('428C9');
    const { data } = await admin
      .from('collections')
      .select('name, public_value_usd')
      .eq('owner_id', creator.id);
    expect(data).toEqual([{ name: 'Weekend Toys', public_value_usd: null }]);
  });

  it('publishes the value only while the owner shares it', async () => {
    const shown = () =>
      anon().from('collections').select('public_value_usd').eq('id', collectionId).single();
    await creator.client.from('collections').update({ show_value: true }).eq('id', collectionId);
    expect((await shown()).data!.public_value_usd).toBe(4_500_000);
    await creator.client.from('collections').update({ show_value: false }).eq('id', collectionId);
    expect((await shown()).data!.public_value_usd).toBeNull();
    // Sharing with nothing entered shows nothing.
    await creator.client
      .from('collections')
      .update({ show_value: true, value_usd: null })
      .eq('id', collectionId);
    expect((await shown()).data!.public_value_usd).toBeNull();
    await creator.client
      .from('collections')
      .update({ show_value: false, value_usd: 4_500_000 })
      .eq('id', collectionId);
  });

  it('keeps other people from changing or deleting it', async () => {
    const edit = await member.client
      .from('collections')
      .update({ name: 'Mine now' })
      .eq('id', collectionId)
      .select('id');
    expect(edit.data ?? []).toHaveLength(0);
    const remove = await member.client
      .from('collections')
      .delete()
      .eq('id', collectionId)
      .select('id');
    expect(remove.data ?? []).toHaveLength(0);
    const { data } = await admin.from('collections').select('name').eq('id', collectionId).single();
    expect(data!.name).toBe('Weekend Toys');
    // Nobody can make a collection in someone else's name.
    const forged = await member.client
      .from('collections')
      .insert({ name: 'Forged', owner_id: creator.id } as never);
    expect(forged.error?.code).toBe('42501');
  });

  it('rejects names and values outside the limits', async () => {
    const insert = (row: { name: string; value_usd?: number }) =>
      creator.client.from('collections').insert(row);
    expect((await insert({ name: '   ' })).error?.code).toBe('23514');
    expect((await insert({ name: 'x'.repeat(66) })).error?.code).toBe('23514');
    expect((await insert({ name: 'Zero', value_usd: 0 })).error?.code).toBe('23514');
    expect((await insert({ name: 'Huge', value_usd: 1_000_000_000_000 })).error?.code).toBe(
      '23514',
    );
  });
});

describe('collection vehicles', () => {
  it('lets a Creator add a free-text vehicle with reference photos to their own collection', async () => {
    const { data, error } = await creator.client
      .from('collection_vehicles')
      .insert({
        collection_id: collectionId,
        name: 'Lamborghini Veneno',
        year: 2013,
        value_usd: 9_000_000,
        photo_front: photo(creator.id),
        photo_side: photo(creator.id),
      })
      .select(VEHICLE)
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ name: 'Lamborghini Veneno', year: 2013, public_value_usd: null });
    vehicleId = data!.id;
    const seen = await anon().from('collection_vehicles').select(VEHICLE).eq('id', vehicleId);
    expect(seen.data).toHaveLength(1);
  });

  it('hides a vehicle’s value the same way, and returns it to its owner', async () => {
    for (const client of [anon(), member.client, creator.client]) {
      expect(
        (await client.from('collection_vehicles').select('value_usd' as never)).error?.code,
      ).toBe('42501');
      expect((await client.from('collection_vehicles').select('*')).error?.code).toBe('42501');
      for (const embed of ['collection_vehicles(value_usd)', 'collection_vehicles(*)']) {
        const { error } = await client
          .from('collections')
          .select(`id, ${embed}` as never)
          .eq('id', collectionId);
        expect(error?.code, embed).toBe('42501');
      }
    }
    const mine = await creator.client.rpc('my_collection_values', {
      p_collection_id: collectionId,
    });
    expect(mine.data).toContainEqual({
      vehicle_id: vehicleId,
      value_usd: 9_000_000,
      show_value: false,
    });
    await creator.client
      .from('collection_vehicles')
      .update({ show_value: true })
      .eq('id', vehicleId);
    const shown = await anon()
      .from('collection_vehicles')
      .select('public_value_usd')
      .eq('id', vehicleId)
      .single();
    expect(shown.data!.public_value_usd).toBe(9_000_000);
  });

  it('needs a front photo, in the owner’s own folder', async () => {
    const base = { collection_id: collectionId, name: 'Pagani Zonda', year: 2009 };
    const none = await creator.client.from('collection_vehicles').insert(base as never);
    expect(none.error?.code).toBe('23502');
    const stolen = await creator.client
      .from('collection_vehicles')
      .insert({ ...base, photo_front: photo(member.id) });
    expect(stolen.error?.code).toBe('23514');
  });

  it('keeps vehicles out of other people’s collections, and in the one they were added to', async () => {
    await boss.client.rpc('set_creator', { p_user_id: member.id, p_creator: true });
    const intruder = await member.client.from('collection_vehicles').insert({
      collection_id: collectionId,
      name: 'Not yours',
      year: 2020,
      photo_front: photo(member.id),
    });
    expect(intruder.error?.code).toBe('23503');
    const { data: other } = await member.client
      .from('collections')
      .insert({ name: 'Other' })
      .select('id')
      .single();
    const move = await creator.client
      .from('collection_vehicles')
      .update({ collection_id: other!.id } as never)
      .eq('id', vehicleId);
    expect(move.error?.code).toBe('42501');
    await boss.client.rpc('set_creator', { p_user_id: member.id, p_creator: false });
  });

  it('caps a collection at 30 vehicles', async () => {
    const rows = Array.from({ length: 29 }, (_, i) => ({
      collection_id: collectionId,
      name: `Car ${i}`,
      year: 2000,
      photo_front: photo(creator.id),
    }));
    expect((await creator.client.from('collection_vehicles').insert(rows)).error).toBeNull();
    const over = await creator.client.from('collection_vehicles').insert({
      collection_id: collectionId,
      name: 'One too many',
      year: 2000,
      photo_front: photo(creator.id),
    });
    expect(over.error?.code).toBe('CZ409');
    // The cap answers its owner only. Someone else adding to a full collection is told they aren't a
    // Creator, or that the collection isn't theirs: never that it exists and is full.
    const probe = () =>
      member.client.from('collection_vehicles').insert({
        collection_id: collectionId,
        name: 'Probe',
        year: 2000,
        photo_front: photo(member.id),
      });
    expect((await probe()).error?.code).toBe('42501');
    await boss.client.rpc('set_creator', { p_user_id: member.id, p_creator: true });
    expect((await probe()).error?.code).toBe('23503');
    await boss.client.rpc('set_creator', { p_user_id: member.id, p_creator: false });
  });
});

describe('visibility', () => {
  it('hides a Creator’s collections from people they have blocked', async () => {
    await creator.client.from('blocks').insert({ blocked_id: member.id });
    const { data } = await member.client.from('collections').select('id').eq('id', collectionId);
    expect(data).toHaveLength(0);
    const vehicles = await member.client
      .from('collection_vehicles')
      .select('id')
      .eq('collection_id', collectionId);
    expect(vehicles.data).toHaveLength(0);
    await creator.client.from('blocks').delete().eq('blocked_id', member.id);
    expect(
      (await member.client.from('collections').select('id').eq('id', collectionId)).data,
    ).toHaveLength(1);
    // The other way round too: someone who blocked the Creator stops seeing their collections.
    await member.client.from('blocks').insert({ blocked_id: creator.id });
    expect(
      (await member.client.from('collections').select('id').eq('id', collectionId)).data,
    ).toHaveLength(0);
    await member.client.from('blocks').delete().eq('blocked_id', creator.id);
  });

  it('takes collections out of public view when approval is removed, without deleting them', async () => {
    await boss.client.rpc('set_creator', { p_user_id: creator.id, p_creator: false });
    for (const client of [anon(), member.client]) {
      expect(
        (await client.from('collections').select('id').eq('id', collectionId)).data,
      ).toHaveLength(0);
      expect(
        (await client.from('collection_vehicles').select('id').eq('id', vehicleId)).data,
      ).toHaveLength(0);
    }
    // The owner still sees them and what they entered, can't edit or add, and can clean up.
    expect(
      (await creator.client.from('collections').select('id').eq('id', collectionId)).data,
    ).toHaveLength(1);
    const mine = await creator.client.rpc('my_collection_values', {
      p_collection_id: collectionId,
    });
    expect(mine.data).toContainEqual({ vehicle_id: null, value_usd: 4_500_000, show_value: false });
    expect(
      (await creator.client.from('collections').update({ name: 'Renamed' }).eq('id', collectionId))
        .error?.code,
    ).toBe('42501');
    expect((await creator.client.from('collections').insert({ name: 'Another' })).error?.code).toBe(
      '42501',
    );
    const removed = await creator.client
      .from('collection_vehicles')
      .delete()
      .eq('id', vehicleId)
      .select('id');
    expect(removed.data).toHaveLength(1);
  });

  it('caps a Creator at 20 collections, and deleting one removes its vehicles', async () => {
    await boss.client.rpc('set_creator', { p_user_id: creator.id, p_creator: true });
    const rows = Array.from({ length: 19 }, (_, i) => ({ name: `Collection ${i}` }));
    expect((await creator.client.from('collections').insert(rows)).error).toBeNull();
    expect(
      (await creator.client.from('collections').insert({ name: 'Too many' })).error?.code,
    ).toBe('CZ409');
    expect(
      (await creator.client.from('collections').delete().eq('id', collectionId)).error,
    ).toBeNull();
    const { data } = await admin
      .from('collection_vehicles')
      .select('id')
      .eq('collection_id', collectionId);
    expect(data).toHaveLength(0);
  });
});

describe('daily limits', () => {
  const approved = async () => {
    const user = await createUser('busy');
    await boss.client.rpc('set_creator', { p_user_id: user.id, p_creator: true });
    return user;
  };

  it('stop a Creator who keeps adding collections', async () => {
    const busy = await approved();
    const twenty = Array.from({ length: 20 }, (_, i) => ({ name: `Run ${i}` }));
    let code: string | undefined;
    // Fill the 20 and clear them, over and over: it's the daily limit that stops this, not the cap.
    for (let round = 0; round < 4 && !code; round++) {
      code = (await busy.client.from('collections').insert(twenty)).error?.code;
      await busy.client.from('collections').delete().eq('owner_id', busy.id);
    }
    expect(code).toBe('CZ429');
  });

  it('stop a Creator who keeps adding vehicles', async () => {
    const busy = await approved();
    let code: string | undefined;
    for (let n = 0; n < 12 && !code; n++) {
      const { data } = await busy.client
        .from('collections')
        .insert({ name: `Run ${n}` })
        .select('id')
        .single();
      const thirty = Array.from({ length: 30 }, (_, i) => ({
        collection_id: data!.id,
        name: `Car ${i}`,
        year: 2000,
        photo_front: photo(busy.id),
      }));
      code = (await busy.client.from('collection_vehicles').insert(thirty)).error?.code;
    }
    expect(code).toBe('CZ429');
  });
});
