import type { VehicleModelStatus, VehiclePhotos } from '@carza/shared';
import type { TypedClient } from '../index';

// Collections belong to approved Creators and are public on their profile. A value is public only
// while its owner shares it: the tables expose `public_value_usd` (null when hidden) and never the raw
// entry, so every select here names its columns (`*` is refused by the column-level grants).

export type CollectionSummary = {
  id: string;
  name: string;
  /** The owner-entered value in whole US dollars, only while they share it. */
  publicValue: number | null;
  vehicleCount: number;
  /** The first vehicle's front photo: the collection's cover. */
  coverPath: string | null;
  /** The first vehicle's side photo, used as the Creator's profile banner. */
  sidePath: string | null;
};

/** A Creator's collections, oldest first (their first is "Collection 01"); `id` settles a tie. */
export async function getCollections(
  client: TypedClient,
  ownerId: string,
): Promise<CollectionSummary[]> {
  const { data, error } = await client
    .from('collections')
    .select(
      `id, name, public_value_usd,
      vehicles:collection_vehicles!collection_vehicles_collection_id_owner_id_fkey ( photo_front, photo_side )`,
    )
    .eq('owner_id', ownerId)
    .order('created_at')
    .order('id')
    .order('created_at', { referencedTable: 'vehicles' })
    .order('id', { referencedTable: 'vehicles' });
  if (error) throw error;
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    publicValue: c.public_value_usd,
    vehicleCount: c.vehicles.length,
    coverPath: c.vehicles[0]?.photo_front ?? null,
    sidePath: c.vehicles[0]?.photo_side ?? null,
  }));
}

export type CollectionVehicle = {
  id: string;
  name: string;
  year: number;
  /** The owner-entered value in whole US dollars, only while they share it. */
  publicValue: number | null;
  /** Reference photos by angle; the front photo is always there. */
  photos: VehiclePhotos & { front: string };
  /**
   * Its 3D model, where the person asking may have it: an approved one, for anyone who can see the
   * vehicle. Carza's admins also get one that is waiting or withdrawn (the database decides).
   */
  model: { id: string; status: VehicleModelStatus; bytes: number } | null;
};

export type CollectionDetail = {
  id: string;
  name: string;
  description: string | null;
  publicValue: number | null;
  /** Its place among the owner's collections, from 1. */
  number: number;
  owner: { id: string; username: string; display_name: string };
  vehicles: CollectionVehicle[];
};

/** One collection with its owner and vehicles, or null when it's gone, hidden by a block, or its owner is no longer a Creator. */
export async function getCollection(
  client: TypedClient,
  collectionId: string,
): Promise<CollectionDetail | null> {
  const { data, error } = await client
    .from('collections')
    .select(
      `id, name, description, public_value_usd,
      owner:profiles!collections_owner_id_fkey ( id, username, display_name ),
      vehicles:collection_vehicles!collection_vehicles_collection_id_owner_id_fkey (
        id, name, year, public_value_usd, photo_front, photo_side, photo_rear, photo_top,
        model:collection_vehicle_models ( id, status, bytes )
      )`,
    )
    .eq('id', collectionId)
    .order('created_at', { referencedTable: 'vehicles' })
    .order('id', { referencedTable: 'vehicles' })
    .maybeSingle();
  if (error) throw error;
  if (!data?.owner) return null;

  // The owner's collections in the same order as their profile (20 at most), to number this one.
  const { data: siblings, error: siblingsError } = await client
    .from('collections')
    .select('id')
    .eq('owner_id', data.owner.id)
    .order('created_at')
    .order('id');
  if (siblingsError) throw siblingsError;

  return {
    id: data.id,
    name: data.name,
    description: data.description,
    publicValue: data.public_value_usd,
    number: siblings.findIndex((c) => c.id === data.id) + 1,
    owner: data.owner,
    vehicles: data.vehicles.map((v) => ({
      id: v.id,
      name: v.name,
      year: v.year,
      publicValue: v.public_value_usd,
      photos: { front: v.photo_front, side: v.photo_side, rear: v.photo_rear, top: v.photo_top },
      model: v.model
        ? { id: v.model.id, status: v.model.status as VehicleModelStatus, bytes: v.model.bytes }
        : null,
    })),
  };
}

type OwnerValue = { valueUsd: number | null; showValue: boolean };
export type CollectionOwnerValues = OwnerValue & {
  /** By vehicle id. */
  vehicles: Record<string, OwnerValue>;
};

/**
 * What a Creator entered for one of their own collections and its vehicles, shared or not, for the
 * edit forms. The database returns nothing for anyone else's collection.
 */
export async function getCollectionOwnerValues(
  client: TypedClient,
  collectionId: string,
): Promise<CollectionOwnerValues | null> {
  const { data, error } = await client.rpc('my_collection_values', {
    p_collection_id: collectionId,
  });
  if (error) throw error;
  const own = data.find((row) => row.vehicle_id === null);
  if (!own) return null;
  return {
    valueUsd: own.value_usd,
    showValue: own.show_value,
    vehicles: Object.fromEntries(
      data.flatMap((row) =>
        row.vehicle_id
          ? [[row.vehicle_id, { valueUsd: row.value_usd, showValue: row.show_value }]]
          : [],
      ),
    ),
  };
}
