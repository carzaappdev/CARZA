import { describe, expect, it } from 'vitest';
import {
  attachVehicleModelSchema,
  COLLECTION_NAME_MAX,
  COLLECTION_VALUE_MAX,
  collectionSchema,
  collectionVehicleSchema,
  collectionVehicleUpdateSchema,
  vehicleModelIdSchema,
  vehicleModelStatusSchema,
} from './collections';

const USER = `${'a'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}`;
const photo = (i: number) =>
  `${USER}/${'b'.repeat(8)}-0000-4000-8000-${String(i).padStart(12, '0')}.jpg`;

describe('collectionSchema', () => {
  it('takes any name the Creator chooses, trimmed', () => {
    expect(collectionSchema.parse({ name: '  Weekend Toys ' })).toEqual({
      name: 'Weekend Toys',
      description: null,
      valueUsd: null,
      showValue: false,
    });
  });
  it('needs a name and keeps it within the limit', () => {
    expect(collectionSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(collectionSchema.safeParse({ name: 'x'.repeat(COLLECTION_NAME_MAX) }).success).toBe(
      true,
    );
    expect(collectionSchema.safeParse({ name: 'x'.repeat(COLLECTION_NAME_MAX + 1) }).success).toBe(
      false,
    );
  });
  it('treats the value as optional: blank and 0 mean none', () => {
    for (const valueUsd of ['', '  ', '0', 0, null, undefined]) {
      expect(collectionSchema.parse({ name: 'A', valueUsd }).valueUsd).toBeNull();
    }
  });
  it('reads whole dollars from a form field', () => {
    expect(collectionSchema.parse({ name: 'A', valueUsd: '4500000' }).valueUsd).toBe(4_500_000);
    expect(collectionSchema.parse({ name: 'A', valueUsd: '$4,500,000' }).valueUsd).toBe(4_500_000);
    expect(collectionSchema.parse({ name: 'A', valueUsd: 125_000 }).valueUsd).toBe(125_000);
  });
  it('rejects values that are not whole, positive and sane', () => {
    for (const valueUsd of ['abc', '12.5', -5, COLLECTION_VALUE_MAX + 1]) {
      expect(collectionSchema.safeParse({ name: 'A', valueUsd }).success, String(valueUsd)).toBe(
        false,
      );
    }
  });
  it('keeps a value even when it is not shared', () => {
    expect(
      collectionSchema.parse({ name: 'A', valueUsd: '900000', showValue: false }),
    ).toMatchObject({ valueUsd: 900_000, showValue: false });
  });
});

describe('collectionVehicleSchema', () => {
  const base = { collectionId: USER, name: 'Lamborghini Veneno', year: '2013' };

  it('needs a front photo and leaves the other angles optional', () => {
    expect(collectionVehicleSchema.safeParse({ ...base, photos: {} }).success).toBe(false);
    expect(collectionVehicleSchema.parse({ ...base, photos: { front: photo(1) } })).toEqual({
      collectionId: USER,
      name: 'Lamborghini Veneno',
      year: 2013,
      valueUsd: null,
      showValue: false,
      photos: { front: photo(1), side: null, rear: null, top: null },
    });
  });
  it('accepts free-text names for cars that are not in the catalog', () => {
    const parsed = collectionVehicleSchema.parse({
      ...base,
      name: ' Pagani Zonda HP Barchetta ',
      photos: { front: photo(1), side: photo(2), rear: photo(3), top: photo(4) },
    });
    expect(parsed.name).toBe('Pagani Zonda HP Barchetta');
    expect(parsed.photos.top).toBe(photo(4));
  });
  it('rejects the same photo used for two angles, and photos outside a user folder', () => {
    expect(
      collectionVehicleSchema.safeParse({ ...base, photos: { front: photo(1), side: photo(1) } })
        .success,
    ).toBe(false);
    expect(
      collectionVehicleSchema.safeParse({ ...base, photos: { front: '../x.jpg' } }).success,
    ).toBe(false);
  });
  it('rejects years before cars existed or too far ahead', () => {
    const photos = { front: photo(1) };
    expect(collectionVehicleSchema.safeParse({ ...base, year: 1700, photos }).success).toBe(false);
    expect(
      collectionVehicleSchema.safeParse({ ...base, year: new Date().getFullYear() + 2, photos })
        .success,
    ).toBe(false);
    expect(collectionVehicleSchema.safeParse({ ...base, year: 1955, photos }).success).toBe(true);
  });
  it('edits by vehicle, without moving it to another collection', () => {
    const parsed = collectionVehicleUpdateSchema.parse({
      vehicleId: USER,
      collectionId: 'ignored',
      name: 'Veneno',
      year: 2013,
      photos: { front: photo(1) },
    });
    expect(parsed).not.toHaveProperty('collectionId');
  });
});

describe('a vehicle’s 3D model (Carza admins)', () => {
  it('is attached by the vehicle’s id and the id its file was uploaded under', () => {
    expect(attachVehicleModelSchema.safeParse({ vehicleId: USER, modelId: USER }).success).toBe(
      true,
    );
    expect(attachVehicleModelSchema.safeParse({ vehicleId: USER }).success).toBe(false);
    expect(
      attachVehicleModelSchema.safeParse({ vehicleId: USER, modelId: '../other' }).success,
    ).toBe(false);
  });
  it('is published or taken back, and nothing else, by its own id', () => {
    for (const status of ['approved', 'withdrawn'])
      expect(vehicleModelStatusSchema.safeParse({ modelId: USER, status }).success, status).toBe(
        true,
      );
    // Waiting is where an attached model starts: nobody sets it by hand.
    expect(vehicleModelStatusSchema.safeParse({ modelId: USER, status: 'pending' }).success).toBe(
      false,
    );
    // Not by its vehicle: the model an admin looked at may no longer be the vehicle's.
    expect(
      vehicleModelStatusSchema.safeParse({ vehicleId: USER, status: 'approved' }).success,
    ).toBe(false);
  });
  it('is removed by its own id', () => {
    expect(vehicleModelIdSchema.safeParse({ modelId: USER }).success).toBe(true);
    expect(vehicleModelIdSchema.safeParse({ vehicleId: USER }).success).toBe(false);
    expect(vehicleModelIdSchema.safeParse({ modelId: 'model' }).success).toBe(false);
  });
});
