import { z } from 'zod';
import { optionalText, userPhotoPath } from './garage';

export const COLLECTIONS_MAX = 20;
export const COLLECTION_MAX_VEHICLES = 30;
export const COLLECTION_NAME_MAX = 65;
export const COLLECTION_DESCRIPTION_MAX = 250;
export const COLLECTION_VEHICLE_NAME_MAX = 80;
/** Values are whole US dollars. */
export const COLLECTION_VALUE_MAX = 999_999_999_999;

const WHOLE_DOLLARS = 'Enter the value in whole dollars.';

/** An optional owner-entered value. Blank or 0 means there isn't one. */
const optionalUsd = z
  .preprocess((v) => {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'string') return v;
    const digits = v.replace(/[$,\s]/g, '');
    return digits === '' ? null : Number(digits);
  }, z.number(WHOLE_DOLLARS).int(WHOLE_DOLLARS).min(0, WHOLE_DOLLARS).max(COLLECTION_VALUE_MAX, 'That value is too large.').nullable())
  .transform((n) => n || null);

/** A Creator's collection. The name is theirs to choose; the value is optional and hidden unless shared. */
export const collectionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the collection.')
    .max(COLLECTION_NAME_MAX, `Names can be up to ${COLLECTION_NAME_MAX} characters.`),
  description: optionalText(
    COLLECTION_DESCRIPTION_MAX,
    `Keep the description under ${COLLECTION_DESCRIPTION_MAX} characters.`,
  ),
  valueUsd: optionalUsd,
  showValue: z.boolean().default(false),
});
export type CollectionInput = z.input<typeof collectionSchema>;

export const collectionIdSchema = z.object({ collectionId: z.guid() });
export const collectionUpdateSchema = collectionSchema.extend({ collectionId: z.guid() });

const optionalPhoto = userPhotoPath.nullish().transform((p) => p ?? null);

const vehicleFields = {
  name: z
    .string()
    .trim()
    .min(1, 'Name the vehicle.')
    .max(
      COLLECTION_VEHICLE_NAME_MAX,
      `Vehicle names can be up to ${COLLECTION_VEHICLE_NAME_MAX} characters.`,
    ),
  year: z.coerce
    .number('Enter the model year.')
    .int('Enter the model year.')
    .min(1886, 'Enter the model year.')
    .refine((y) => y <= new Date().getFullYear() + 1, 'Enter the model year.'),
  valueUsd: optionalUsd,
  showValue: z.boolean().default(false),
  /** Reference photos by angle. The front photo is required; it is also the collection's cover. */
  photos: z
    .object({
      front: userPhotoPath,
      side: optionalPhoto,
      rear: optionalPhoto,
      top: optionalPhoto,
    })
    .refine((p) => {
      const paths = Object.values(p).filter(Boolean);
      return new Set(paths).size === paths.length;
    }, 'That photo is in there twice.'),
};

/** A vehicle shown in a collection: free-text name, because rare cars aren't in the catalog. */
export const collectionVehicleSchema = z.object({ collectionId: z.guid(), ...vehicleFields });
export type CollectionVehicleInput = z.input<typeof collectionVehicleSchema>;

export const collectionVehicleIdSchema = z.object({ vehicleId: z.guid() });

/** Carza admin: attach the model file uploaded under `modelId` to a vehicle. */
export const attachVehicleModelSchema = z.object({ vehicleId: z.guid(), modelId: z.guid() });
/** Carza admin: one model, by its own id: the one the admin is looking at, whatever its vehicle has since. */
export const vehicleModelIdSchema = z.object({ modelId: z.guid() });
/** Carza admin: publish a model, or take it back. */
export const vehicleModelStatusSchema = z.object({
  modelId: z.guid(),
  status: z.enum(['approved', 'withdrawn']),
});
export const collectionVehicleUpdateSchema = z.object({ vehicleId: z.guid(), ...vehicleFields });
