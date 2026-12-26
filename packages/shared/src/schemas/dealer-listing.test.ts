import { describe, expect, it } from 'vitest';
import {
  addListingPhotosSchema,
  createDealerListingSchema,
  dealerListingSchema,
  maxListingYear,
  recordSaleSchema,
} from './dealer-listing';

const base = {
  year: '2024',
  makeId: '21',
  modelId: '204',
  trim: ' SV P530 ',
  stockNumber: ' R2087 ',
  vin: '',
  mileage: '6,140',
  price: '$219,900',
};
const fails = (patch: Record<string, unknown>) =>
  !dealerListingSchema.safeParse({ ...base, ...patch }).success;

describe('dealerListingSchema', () => {
  it('reads what a dealer types', () => {
    expect(dealerListingSchema.parse(base)).toMatchObject({
      year: 2024,
      makeId: 21,
      modelId: 204,
      trim: 'SV P530',
      stockNumber: 'R2087',
      vin: undefined,
      mileage: 6140,
      price: 219_900,
      condition: 'used',
      bodyStyle: undefined,
      description: undefined,
    });
  });

  it('requires year, make, model, stock number, mileage and price', () => {
    for (const field of ['year', 'makeId', 'modelId', 'stockNumber', 'mileage', 'price'])
      expect(fails({ [field]: '' }), field).toBe(true);
  });

  it('says what is missing when a field was never sent', () => {
    // An untouched Model isn't in the form at all: it has to say so in words, not "Invalid input".
    const { modelId: _, ...withoutModel } = base;
    const result = dealerListingSchema.safeParse(withoutModel);
    expect(result.error?.issues.map((i) => i.message)).toEqual(['Choose a model.']);
  });

  it('refuses years, mileage and prices that make no sense', () => {
    for (const bad of [
      { year: '1899' },
      { year: String(maxListingYear() + 1) },
      { year: 'twenty' },
      { mileage: '-5' },
      { mileage: '2000001' },
      { price: '0' },
      { price: '99' },
      { price: '10000001' },
      { price: '219.900,00' },
      { price: 'call for price' },
    ])
      expect(fails(bad), JSON.stringify(bad)).toBe(true);
    expect(fails({ year: String(maxListingYear()) })).toBe(false);
    expect(fails({ mileage: '0' })).toBe(false);
  });

  it('takes a 17-character VIN or none at all', () => {
    expect(dealerListingSchema.parse({ ...base, vin: ' salga2ae8fa123456 ' }).vin).toBe(
      'SALGA2AE8FA123456',
    );
    for (const vin of ['SALGA2AE8FA12345', 'SALGA2AE8FA1234567', 'IOQIOQIOQIOQIOQIO'])
      expect(fails({ vin }), vin).toBe(true);
  });

  it('takes the optional facts when given, and only from the lists', () => {
    const parsed = dealerListingSchema.parse({
      ...base,
      condition: 'certified',
      bodyStyle: 'suv',
      drivetrain: 'awd',
      transmission: '',
      fuelType: 'gasoline',
      exteriorColor: ' Carpathian Grey ',
    });
    expect(parsed).toMatchObject({
      condition: 'certified',
      bodyStyle: 'suv',
      drivetrain: 'awd',
      transmission: undefined,
      fuelType: 'gasoline',
      exteriorColor: 'Carpathian Grey',
    });
    expect(fails({ bodyStyle: 'spaceship' })).toBe(true);
    expect(fails({ condition: 'mint' })).toBe(true);
    // Left blank, a car is used.
    expect(dealerListingSchema.parse({ ...base, condition: '' }).condition).toBe('used');
  });
});

describe('createDealerListingSchema', () => {
  it('needs the dealership and whether to publish', () => {
    const input = { ...base, dealershipId: '2780d0b0-30e1-3aba-be62-46a741903580', publish: true };
    expect(createDealerListingSchema.safeParse(input).success).toBe(true);
    expect(createDealerListingSchema.safeParse(base).success).toBe(false);
    expect(createDealerListingSchema.safeParse({ ...input, publish: 'yes' }).success).toBe(false);
  });
});

describe('recordSaleSchema', () => {
  const sale = {
    listingId: '9fe93590-05ce-d3aa-e56c-40502412b4a3',
    source: 'carza',
    amount: '449,000',
  };

  it('keeps where it sold and for how much', () => {
    expect(recordSaleSchema.parse(sale)).toMatchObject({
      source: 'carza',
      amount: 449_000,
      soldOn: undefined,
      note: undefined,
    });
    expect(
      recordSaleSchema.parse({ ...sale, source: 'elsewhere', soldOn: '2026-12-06' }),
    ).toMatchObject({ source: 'elsewhere', soldOn: '2026-12-06' });
  });

  it('needs a source from the two choices and a real amount', () => {
    for (const bad of [
      { source: '' },
      { source: 'ebay' },
      { amount: '' },
      { amount: '0' },
      { soldOn: 'yesterday' },
    ])
      expect(recordSaleSchema.safeParse({ ...sale, ...bad }).success, JSON.stringify(bad)).toBe(
        false,
      );
  });
});

describe('addListingPhotosSchema', () => {
  const listingId = '9fe93590-05ce-d3aa-e56c-40502412b4a3';
  const photo = (folder = listingId) => ({
    path: `${folder}/0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21.jpg`,
    width: 1600,
    height: 1200,
  });

  it('accepts photos in the listing’s own folder', () => {
    expect(addListingPhotosSchema.safeParse({ listingId, photos: [photo()] }).success).toBe(true);
  });

  it('refuses photos from another folder, odd paths, and more than thirty', () => {
    const other = '2780d0b0-30e1-3aba-be62-46a741903580';
    expect(addListingPhotosSchema.safeParse({ listingId, photos: [photo(other)] }).success).toBe(
      false,
    );
    expect(
      addListingPhotosSchema.safeParse({
        listingId,
        photos: [{ ...photo(), path: `${listingId}/../x.jpg` }],
      }).success,
    ).toBe(false);
    expect(addListingPhotosSchema.safeParse({ listingId, photos: [] }).success).toBe(false);
    expect(
      addListingPhotosSchema.safeParse({
        listingId,
        photos: Array.from({ length: 31 }, () => photo()),
      }).success,
    ).toBe(false);
  });
});
