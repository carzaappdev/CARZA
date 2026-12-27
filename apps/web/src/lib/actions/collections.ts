'use server';

import { revalidatePath } from 'next/cache';
import {
  COLLECTION_MAX_VEHICLES,
  COLLECTIONS_MAX,
  collectionIdSchema,
  collectionSchema,
  collectionUpdateSchema,
  collectionVehicleIdSchema,
  collectionVehicleSchema,
  collectionVehicleUpdateSchema,
  fail,
  ok,
  spareModelFiles,
  VEHICLE_ANGLES,
  VEHICLE_MODEL,
  type ActionResult,
  type VehiclePhotos,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { deleteFiles } from '@/lib/stored-files';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

// Every write here runs as the signed-in user. The database allows it only for their own rows and only
// while a Carza admin has them approved as a Creator, so these checks can't be skipped from the client.

const PHOTO_COLUMNS = 'photo_front, photo_side, photo_rear, photo_top' as const;
type PhotoRow = {
  photo_front: string;
  photo_side: string | null;
  photo_rear: string | null;
  photo_top: string | null;
};

const photoColumns = (photos: VehiclePhotos & { front: string }) => ({
  photo_front: photos.front,
  photo_side: photos.side,
  photo_rear: photos.rear,
  photo_top: photos.top,
});
const photoPaths = (row: PhotoRow) =>
  [row.photo_front, row.photo_side, row.photo_rear, row.photo_top].filter((p): p is string => !!p);

/**
 * Deletes the 3D model files in a member's folder that none of their vehicles has any more. Called
 * after they delete a vehicle or a collection: a model's record goes with its vehicle, its file does
 * not. Those files are Carza's to handle (a Creator can't remove one, or even see one that isn't
 * published), so this is done with the secret key, and only ever inside the folder of the member who
 * is signed in. Where the key isn't configured the files stay: private, with nothing pointing to them.
 *
 * A file that has only just arrived is left alone (spareModelFiles): an admin may be about to attach
 * it. The folder is listed before the models are read, so a model attached in between is counted.
 * One listing is the whole folder: a member's models are far fewer than the thousand it asks for
 * (COLLECTIONS_MAX collections of COLLECTION_MAX_VEHICLES vehicles, one model each).
 */
async function dropSpareModelFiles(ownerId: string) {
  const admin = createAdminClient();
  if (!admin) return;
  const store = admin.storage.from(VEHICLE_MODEL.bucket);
  const files = await store.list(ownerId, { limit: 1000 });
  const models = await admin
    .from('collection_vehicle_models')
    .select('storage_path')
    .eq('owner_id', ownerId);
  // Without both answers there is no telling which files are spare: leave them all.
  if (files.error || models.error) return;
  const spare = spareModelFiles(
    ownerId,
    files.data,
    models.data.map((m) => m.storage_path),
    Date.now(),
  );
  if (!spare.length) return;
  const { error } = await store.remove(spare);
  if (error) console.error('dropSpareModelFiles failed', { paths: spare, userId: ownerId });
}

function writeError(
  action: string,
  error: { code: string },
  userId: string,
  cap: string,
): ActionResult<never> {
  if (error.code === 'CZ409') return fail('CONFLICT', cap);
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'That’s a lot for one day. Try tomorrow.');
  // Row level security refused: not approved as a Creator (or approval was removed).
  if (error.code === '42501') {
    return fail('FORBIDDEN', 'Collections are for approved Carza Creators.');
  }
  if (error.code === '23503') return fail('NOT_FOUND', 'That collection isn’t yours.');
  console.error(`${action} failed`, { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save that. Try again.');
}

function revalidateCollections(collectionId?: string) {
  revalidatePath('/u/[username]', 'page');
  revalidatePath('/account/collections');
  if (collectionId) revalidatePath(`/collections/${collectionId}`);
}

export async function createCollection(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = collectionSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That collection isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { name, description, valueUsd, showValue } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('collections')
    .insert({ name, description, value_usd: valueUsd, show_value: showValue })
    .select('id')
    .single();
  if (error) {
    return writeError(
      'createCollection',
      error,
      user.id,
      `You can have up to ${COLLECTIONS_MAX} collections.`,
    );
  }
  revalidateCollections();
  return ok({ id: data.id });
}

export async function updateCollection(input: unknown): Promise<ActionResult<null>> {
  const parsed = collectionUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That collection isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { collectionId, name, description, valueUsd, showValue } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('collections')
    .update({ name, description, value_usd: valueUsd, show_value: showValue })
    .eq('id', collectionId)
    .eq('owner_id', user.id)
    .select('id');
  if (error) return writeError('updateCollection', error, user.id, '');
  if (!data.length) return fail('NOT_FOUND', 'That collection isn’t yours.');
  revalidateCollections(collectionId);
  return ok(null);
}

export async function deleteCollection(input: unknown): Promise<ActionResult<null>> {
  const parsed = collectionIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { collectionId } = parsed.data;
  // The vehicles go with the collection, so collect their photos first.
  const { data: vehicles, error: unread } = await supabase
    .from('collection_vehicles')
    .select(PHOTO_COLUMNS)
    .eq('collection_id', collectionId)
    .eq('owner_id', user.id);
  if (unread) {
    console.error('deleteCollection: photos not read', { code: unread.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t delete the collection. Try again.');
  }
  const { data, error } = await supabase
    .from('collections')
    .delete()
    .eq('id', collectionId)
    .eq('owner_id', user.id)
    .select('id');
  if (error) {
    console.error('deleteCollection failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t delete the collection. Try again.');
  }
  if (!data.length) return fail('NOT_FOUND', 'That collection isn’t yours.');
  await deleteFiles(supabase, 'post-photos', vehicles.flatMap(photoPaths));
  await dropSpareModelFiles(user.id);
  revalidateCollections(collectionId);
  return ok(null);
}

export async function addCollectionVehicle(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = collectionVehicleSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That vehicle isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { collectionId, name, year, valueUsd, showValue, photos } = parsed.data;
  if (VEHICLE_ANGLES.some((a) => photos[a] && !photos[a].startsWith(`${user.id}/`))) {
    return fail('FORBIDDEN', 'That photo isn’t yours.');
  }

  // The owner is set by the database; its composite key rejects someone else's collection.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('collection_vehicles')
    .insert({
      collection_id: collectionId,
      name,
      year,
      value_usd: valueUsd,
      show_value: showValue,
      ...photoColumns(photos),
    })
    .select('id')
    .single();
  if (error) {
    return writeError(
      'addCollectionVehicle',
      error,
      user.id,
      `A collection holds up to ${COLLECTION_MAX_VEHICLES} vehicles.`,
    );
  }
  revalidateCollections(collectionId);
  return ok({ id: data.id });
}

export async function updateCollectionVehicle(input: unknown): Promise<ActionResult<null>> {
  const parsed = collectionVehicleUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That vehicle isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { vehicleId, name, year, valueUsd, showValue, photos } = parsed.data;
  if (VEHICLE_ANGLES.some((a) => photos[a] && !photos[a].startsWith(`${user.id}/`))) {
    return fail('FORBIDDEN', 'That photo isn’t yours.');
  }

  const supabase = await createClient();
  const { data: before } = await supabase
    .from('collection_vehicles')
    .select(`collection_id, ${PHOTO_COLUMNS}`)
    .eq('id', vehicleId)
    .eq('owner_id', user.id)
    .maybeSingle();
  if (!before) return fail('NOT_FOUND', 'That vehicle isn’t in your collection.');

  const { error } = await supabase
    .from('collection_vehicles')
    .update({ name, year, value_usd: valueUsd, show_value: showValue, ...photoColumns(photos) })
    .eq('id', vehicleId)
    .eq('owner_id', user.id);
  if (error) return writeError('updateCollectionVehicle', error, user.id, '');

  // Delete the photos that were replaced or taken out.
  const kept = new Set<string>(Object.values(photos).filter((p): p is string => !!p));
  const dropped = photoPaths(before).filter((p) => !kept.has(p));
  await deleteFiles(supabase, 'post-photos', dropped);
  revalidateCollections(before.collection_id);
  return ok(null);
}

export async function removeCollectionVehicle(input: unknown): Promise<ActionResult<null>> {
  const parsed = collectionVehicleIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('collection_vehicles')
    .delete()
    .eq('id', parsed.data.vehicleId)
    .eq('owner_id', user.id)
    .select(`collection_id, ${PHOTO_COLUMNS}`);
  if (error) {
    console.error('removeCollectionVehicle failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove the vehicle. Try again.');
  }
  const removed = data[0];
  if (!removed) return fail('NOT_FOUND', 'That vehicle isn’t in your collection.');
  await deleteFiles(supabase, 'post-photos', photoPaths(removed));
  await dropSpareModelFiles(user.id);
  revalidateCollections(removed.collection_id);
  return ok(null);
}
