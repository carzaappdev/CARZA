import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TypedClient } from '../../src';
import { admin, anon, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// A collection vehicle's 3D model: Carza supplies it, a Carza admin attaches and publishes it, and
// only a published model is ever seen, by people who can see the vehicle. The file follows its record.

const BUCKET = 'vehicle-models';
const MODEL = 'id, vehicle_id, owner_id, storage_path, bytes, status';

/** A binary glTF: the header ("glTF", version 2, total length) and an empty scene. */
function glb() {
  const json = Buffer.from('{"asset":{"version":"2.0"}}   ');
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + json.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return new Blob([head, json], { type: 'model/gltf-binary' });
}
const FILE = glb();
const pathOf = (ownerId: string, modelId: string) => `${ownerId}/${modelId}.glb`;

let creator: TestUser;
let other: TestUser;
let member: TestUser;
let boss: TestUser;
let vehicleId: string;
let spareVehicleId: string;
let otherVehicleId: string;
let modelId: string;
/** The model the vehicle had before it was replaced. */
let replacedId: string;
const uploaded: string[] = [];

/** A collection with one vehicle, made by its (approved) Creator. */
async function vehicleOf(owner: TestUser, name: string) {
  const { data: collection, error } = await owner.client
    .from('collections')
    .insert({ name: `${name}'s garage` })
    .select('id')
    .single();
  if (error) throw error;
  const { data: vehicle, error: vErr } = await owner.client
    .from('collection_vehicles')
    .insert({
      collection_id: collection.id,
      name,
      year: 2020,
      photo_front: `${owner.id}/${randomUUID()}.webp`,
    })
    .select('id')
    .single();
  if (vErr) throw vErr;
  return vehicle.id;
}

/** Puts a model file in `ownerId`'s folder as `user`, the way the admin screen does. */
async function upload(user: TestUser, ownerId: string, id = randomUUID(), file = FILE) {
  const path = pathOf(ownerId, id);
  const { error } = await user.client.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type });
  if (!error) uploaded.push(path);
  return { id, path, error };
}

const attach = (user: TestUser | TypedClient, vehicle: string, model: string) =>
  ('client' in user ? user.client : user).rpc('admin_attach_vehicle_model', {
    p_vehicle_id: vehicle,
    p_model_id: model,
  });
const setStatus = (user: TestUser | TypedClient, model: string, status: string) =>
  ('client' in user ? user.client : user).rpc('admin_set_vehicle_model_status', {
    p_model_id: model,
    p_status: status,
  });
const remove = (user: TestUser | TypedClient, model: string) =>
  ('client' in user ? user.client : user).rpc('admin_remove_vehicle_model', {
    p_model_id: model,
  });

/** The model of `vehicle` as `client` is given it, straight and through its vehicle. */
async function seenBy(client: TypedClient, vehicle = vehicleId) {
  const direct = await client
    .from('collection_vehicle_models')
    .select(MODEL)
    .eq('vehicle_id', vehicle);
  const through = await client
    .from('collection_vehicles')
    .select('id, model:collection_vehicle_models ( id, status )')
    .eq('id', vehicle)
    .maybeSingle();
  expect(direct.error).toBeNull();
  expect(through.error).toBeNull();
  // The two ways of asking never disagree.
  expect(through.data?.model?.id ?? null).toBe(direct.data![0]?.id ?? null);
  return direct.data![0] ?? null;
}

/** Whether `client` can get the file: a signed link, and the bytes themselves. */
async function canFetch(client: TypedClient, path: string) {
  const signed = await client.storage.from(BUCKET).createSignedUrl(path, 60);
  const direct = await client.storage.from(BUCKET).download(path);
  // Signing and downloading are the same question to Storage.
  expect(!signed.error).toBe(!direct.error);
  if (signed.error) return false;
  const got = await fetch(signed.data.signedUrl);
  expect(got.ok).toBe(true);
  expect((await got.arrayBuffer()).byteLength).toBe(FILE.size);
  return true;
}

beforeAll(async () => {
  [creator, other, member, boss] = await Promise.all([
    createUser('creator'),
    createUser('other-creator'),
    createUser('member'),
    createCarzaAdmin('boss'),
  ]);
  for (const user of [creator, other]) {
    const { error } = await boss.client.rpc('set_creator', { p_user_id: user.id, p_creator: true });
    if (error) throw error;
  }
  vehicleId = await vehicleOf(creator, 'Blue Coupe');
  spareVehicleId = await vehicleOf(creator, 'Spare Coupe');
  otherVehicleId = await vehicleOf(other, 'Red Wagon');
});
afterAll(async () => {
  if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded);
  await cleanup();
});

describe('the model store', () => {
  it('is private, for .glb files up to 50 MB', async () => {
    const { data } = await admin.storage.getBucket(BUCKET);
    expect(data).toMatchObject({
      public: false,
      file_size_limit: 50 * 1024 * 1024,
      allowed_mime_types: ['model/gltf-binary'],
    });
  });

  it('takes a file from nobody but a Carza admin: not the vehicle’s owner, a member or a visitor', async () => {
    expect((await upload(creator, creator.id)).error).not.toBeNull();
    expect((await upload(member, creator.id)).error).not.toBeNull();
    expect((await upload(member, member.id)).error).not.toBeNull();
    const visitor = await anon()
      .storage.from(BUCKET)
      .upload(pathOf(creator.id, randomUUID()), FILE, { contentType: FILE.type });
    expect(visitor.error).not.toBeNull();
    expect((await admin.storage.from(BUCKET).list(creator.id)).data).toEqual([]);
  });

  it('takes an admin’s file only into a Creator’s folder, under an id, as a .glb', async () => {
    // Not for someone who isn't a Creator, and not outside the {owner}/{id}.glb shape.
    expect((await upload(boss, member.id)).error).not.toBeNull();
    for (const path of [
      `${creator.id}/model.glb`,
      `${creator.id}/${randomUUID()}.gltf`,
      `${creator.id}/nested/${randomUUID()}.glb`,
      `${randomUUID()}.glb`,
    ]) {
      const { error } = await boss.client.storage
        .from(BUCKET)
        .upload(path, FILE, { contentType: FILE.type });
      expect(error, path).not.toBeNull();
    }
    // The store itself refuses anything not declared a binary glTF.
    const png = new Blob([new Uint8Array(8)], { type: 'image/png' });
    expect((await upload(boss, creator.id, randomUUID(), png)).error).not.toBeNull();

    const ok = await upload(boss, creator.id);
    expect(ok.error).toBeNull();
    modelId = ok.id;
  });

  it('shows a file that isn’t attached to nobody but Carza’s admins', async () => {
    const path = pathOf(creator.id, modelId);
    for (const client of [anon(), member.client, creator.client]) {
      expect(await canFetch(client, path)).toBe(false);
    }
    expect(await canFetch(boss.client, path)).toBe(true);
    expect((await fetch(anon().storage.from(BUCKET).getPublicUrl(path).data.publicUrl)).ok).toBe(
      false,
    );
  });
});

describe('attaching a model', () => {
  it('is for Carza’s admins only', async () => {
    for (const user of [creator, member]) {
      expect((await attach(user, vehicleId, modelId)).error?.code).toBe('42501');
    }
    expect((await attach(anon(), vehicleId, modelId)).error).not.toBeNull();
    expect(await seenBy(boss.client)).toBeNull();
  });

  it('needs the vehicle and the uploaded file to be there', async () => {
    expect((await attach(boss, randomUUID(), modelId)).error?.code).toBe('P0002');
    expect((await attach(boss, vehicleId, randomUUID())).error?.code).toBe('P0002');
    // A file in one Creator's folder can't become the model of another Creator's vehicle.
    expect((await attach(boss, otherVehicleId, modelId)).error?.code).toBe('P0002');
    expect(await seenBy(boss.client, otherVehicleId)).toBeNull();
  });

  it('leaves it waiting: Carza’s admins see it, and nobody else learns it exists', async () => {
    const { data, error } = await attach(boss, vehicleId, modelId);
    expect(error).toBeNull();
    expect(data).toBeNull(); // nothing was replaced

    expect(await seenBy(boss.client)).toEqual({
      id: modelId,
      vehicle_id: vehicleId,
      owner_id: creator.id,
      storage_path: pathOf(creator.id, modelId),
      bytes: FILE.size,
      status: 'pending',
    });
    for (const client of [anon(), member.client, creator.client]) {
      expect(await seenBy(client)).toBeNull();
      expect(await canFetch(client, pathOf(creator.id, modelId))).toBe(false);
    }
    expect(await canFetch(boss.client, pathOf(creator.id, modelId))).toBe(true);
  });

  it('never says which admin attached or published it', async () => {
    for (const client of [anon(), member.client, creator.client, boss.client]) {
      for (const column of ['added_by', 'approved_by', 'approved_at', '*']) {
        const { error } = await client.from('collection_vehicle_models').select(column as never);
        expect(error?.code, column).toBe('42501');
      }
    }
  });

  it('can’t be written to directly, by anyone', async () => {
    for (const client of [anon(), member.client, creator.client, boss.client]) {
      const table = () => client.from('collection_vehicle_models');
      const insert = await table().insert({
        vehicle_id: spareVehicleId,
        owner_id: creator.id,
        storage_path: pathOf(creator.id, randomUUID()),
        bytes: 1,
      } as never);
      expect(insert.error?.code).toBe('42501');
      const update = await table()
        .update({ status: 'approved' } as never)
        .eq('id', modelId);
      expect(update.error?.code).toBe('42501');
      expect((await table().delete().eq('id', modelId)).error?.code).toBe('42501');
    }
    expect((await seenBy(boss.client))?.status).toBe('pending');
  });
});

describe('publishing a model', () => {
  it('is for Carza’s admins only, and only to "approved" or "withdrawn"', async () => {
    for (const user of [creator, member]) {
      expect((await setStatus(user, modelId, 'approved')).error?.code).toBe('42501');
    }
    expect((await setStatus(anon(), modelId, 'approved')).error).not.toBeNull();
    for (const status of ['pending', 'public', '']) {
      expect((await setStatus(boss, modelId, status)).error?.code, status).toBe('22023');
    }
    // By the model's own id: a vehicle's id, or no model's, publishes nothing.
    for (const notAModel of [vehicleId, randomUUID()]) {
      expect((await setStatus(boss, notAModel, 'approved')).error?.code).toBe('P0002');
    }
    expect((await seenBy(boss.client))?.status).toBe('pending');
  });

  it('shows it, and its file, to everyone who can see the vehicle', async () => {
    expect((await setStatus(boss, modelId, 'approved')).error).toBeNull();
    for (const client of [anon(), member.client, creator.client, boss.client]) {
      expect(await seenBy(client)).toMatchObject({ id: modelId, status: 'approved' });
      expect(await canFetch(client, pathOf(creator.id, modelId))).toBe(true);
    }
    // Still not by the store's public address: the bucket is private.
    const open = anon().storage.from(BUCKET).getPublicUrl(pathOf(creator.id, modelId));
    expect((await fetch(open.data.publicUrl)).ok).toBe(false);
  });

  it('hides it from someone the Creator blocked, and from someone who blocked the Creator', async () => {
    const path = pathOf(creator.id, modelId);
    await creator.client.from('blocks').insert({ blocked_id: member.id });
    expect(await seenBy(member.client)).toBeNull();
    expect(await canFetch(member.client, path)).toBe(false);
    await creator.client.from('blocks').delete().eq('blocked_id', member.id);
    expect(await canFetch(member.client, path)).toBe(true);

    await member.client.from('blocks').insert({ blocked_id: creator.id });
    expect(await seenBy(member.client)).toBeNull();
    expect(await canFetch(member.client, path)).toBe(false);
    await member.client.from('blocks').delete().eq('blocked_id', creator.id);
  });

  it('goes out of public view with the vehicle when the owner stops being a Creator', async () => {
    const path = pathOf(creator.id, modelId);
    await boss.client.rpc('set_creator', { p_user_id: creator.id, p_creator: false });
    for (const client of [anon(), member.client]) {
      expect(await seenBy(client)).toBeNull();
      expect(await canFetch(client, path)).toBe(false);
    }
    await boss.client.rpc('set_creator', { p_user_id: creator.id, p_creator: true });
    expect(await canFetch(anon(), path)).toBe(true);
  });

  it('lets nobody but a Carza admin delete or replace the file', async () => {
    const path = pathOf(creator.id, modelId);
    for (const client of [anon(), member.client, creator.client]) {
      const store = client.storage.from(BUCKET);
      expect((await store.remove([path])).data ?? []).toEqual([]);
      expect((await store.update(path, FILE, { contentType: FILE.type })).error).not.toBeNull();
      expect((await store.move(path, pathOf(creator.id, randomUUID()))).error).not.toBeNull();
    }
    // Not even an admin overwrites a model's file in place: a new file is a new model.
    const overwrite = await boss.client.storage
      .from(BUCKET)
      .upload(path, FILE, { contentType: FILE.type, upsert: true });
    expect(overwrite.error).not.toBeNull();
    expect(await canFetch(anon(), path)).toBe(true);
  });

  it('takes it back: withdrawn, it is Carza’s alone again', async () => {
    expect((await setStatus(boss, modelId, 'withdrawn')).error).toBeNull();
    for (const client of [anon(), member.client, creator.client]) {
      expect(await seenBy(client)).toBeNull();
      expect(await canFetch(client, pathOf(creator.id, modelId))).toBe(false);
    }
    expect((await seenBy(boss.client))?.status).toBe('withdrawn');
    expect(await canFetch(boss.client, pathOf(creator.id, modelId))).toBe(true);
    expect((await setStatus(boss, modelId, 'approved')).error).toBeNull();
  });
});

describe('replacing and removing a model', () => {
  it('replaces the vehicle’s one model with a new file, which waits for approval again', async () => {
    const next = await upload(boss, creator.id);
    expect(next.error).toBeNull();
    const { data: replaced, error } = await attach(boss, vehicleId, next.id);
    expect(error).toBeNull();
    // The answer names the file that is no longer anyone's model, for the caller to delete.
    expect(replaced).toBe(pathOf(creator.id, modelId));

    expect(await seenBy(boss.client)).toMatchObject({ id: next.id, status: 'pending' });
    for (const client of [anon(), member.client, creator.client]) {
      expect(await seenBy(client)).toBeNull();
      // Neither the new file nor the old one, which nothing points to any more.
      expect(await canFetch(client, next.path)).toBe(false);
      expect(await canFetch(client, replaced!)).toBe(false);
    }
    expect((await boss.client.storage.from(BUCKET).remove([replaced!])).data).toHaveLength(1);
    replacedId = modelId;
    modelId = next.id;
  });

  it('publishes and removes the model that was looked at, never whatever replaced it', async () => {
    // An admin who still has the old model on screen presses Publish, then Remove.
    expect((await setStatus(boss, replacedId, 'approved')).error?.code).toBe('P0002');
    expect((await remove(boss, replacedId)).error?.code).toBe('P0002');
    // The new one is as it was: waiting, and unseen by everyone else.
    expect(await seenBy(boss.client)).toMatchObject({ id: modelId, status: 'pending' });
    expect(await seenBy(anon())).toBeNull();
    expect(await canFetch(anon(), pathOf(creator.id, modelId))).toBe(false);
  });

  it('keeps a file to one vehicle', async () => {
    // The same file can't be made a second vehicle's model: its id is taken.
    expect((await attach(boss, spareVehicleId, modelId)).error?.code).toBe('23505');
    expect(await seenBy(boss.client, spareVehicleId)).toBeNull();
    expect(await seenBy(boss.client)).toMatchObject({ id: modelId });
  });

  it('is removed by Carza’s admins only, who are told which file to delete', async () => {
    for (const user of [creator, member]) {
      expect((await remove(user, modelId)).error?.code).toBe('42501');
    }
    expect((await remove(anon(), modelId)).error).not.toBeNull();
    for (const notAModel of [vehicleId, randomUUID()]) {
      expect((await remove(boss, notAModel)).error?.code).toBe('P0002');
    }
    expect(await seenBy(boss.client)).toMatchObject({ id: modelId });

    const { data: path, error } = await remove(boss, modelId);
    expect(error).toBeNull();
    expect(path).toBe(pathOf(creator.id, modelId));
    expect(await seenBy(boss.client)).toBeNull();
    // The vehicle and its photos are as they were.
    const { data: vehicle } = await anon()
      .from('collection_vehicles')
      .select('id, photo_front')
      .eq('id', vehicleId)
      .single();
    expect(vehicle!.photo_front).toContain(creator.id);
    expect((await boss.client.storage.from(BUCKET).remove([path!])).data).toHaveLength(1);
    expect((await admin.storage.from(BUCKET).exists(path!)).data).toBe(false);
  });

  it('goes with its vehicle when the owner deletes it, and the file is then nobody’s to read', async () => {
    const { id, path, error } = await upload(boss, creator.id);
    expect(error).toBeNull();
    expect((await attach(boss, spareVehicleId, id)).error).toBeNull();
    expect((await setStatus(boss, id, 'approved')).error).toBeNull();
    expect(await canFetch(anon(), path)).toBe(true);

    const gone = await creator.client
      .from('collection_vehicles')
      .delete()
      .eq('id', spareVehicleId)
      .select('id');
    expect(gone.data).toHaveLength(1);
    const { data: left } = await admin
      .from('collection_vehicle_models')
      .select('id')
      .eq('vehicle_id', spareVehicleId);
    expect(left).toEqual([]);
    for (const client of [anon(), member.client, creator.client]) {
      expect(await canFetch(client, path)).toBe(false);
    }
    // The file itself is still in the store for the server to sweep (the owner can't touch it).
    expect((await admin.storage.from(BUCKET).exists(path)).data).toBe(true);
  });
});
