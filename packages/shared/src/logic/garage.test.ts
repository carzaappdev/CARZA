import { describe, expect, it } from 'vitest';
import {
  PART_CATEGORIES,
  PART_GROUPS,
  carTags,
  carTitle,
  partSearchUrl,
  photosWithinLimit,
  primaryCar,
} from './garage';

describe('carTitle', () => {
  it('adds the trim when there is one', () => {
    expect(carTitle({ year: 2019, make: 'Mazda', model: 'MX-5 Miata', trimLevel: 'Club' })).toBe(
      '2019 Mazda MX-5 Miata Club',
    );
    expect(carTitle({ year: 2019, make: 'Subaru', model: 'WRX', trimLevel: null })).toBe(
      '2019 Subaru WRX',
    );
  });
});

describe('carTags', () => {
  it('squashes names into valid tags', () => {
    expect(carTags('Mazda', 'MX-5 Miata')).toEqual(['mx5miata', 'mazdamx5miata', 'miata']);
    expect(carTags('Jeep', 'Grand Cherokee')).toEqual([
      'grandcherokee',
      'jeepgrandcherokee',
      'cherokee',
    ]);
    expect(carTags('Ford', 'F-150')).toEqual(['f150', 'fordf150']);
  });
  it('drops tags that would start with a digit', () => {
    expect(carTags('Toyota', '86')).toEqual(['toyota86']);
    expect(carTags('BMW', '3 Series')).toEqual(['bmw3series']);
    expect(carTags('Tesla', 'Model 3')).toEqual(['model3', 'teslamodel3']);
  });
});

describe('partSearchUrl', () => {
  it('searches for the part on the exact car', () => {
    expect(partSearchUrl({ year: 2020, make: 'Jeep', model: 'Wrangler' }, 'Brake pads')).toBe(
      'https://www.google.com/search?tbm=shop&q=2020%20Jeep%20Wrangler%20Brake%20pads',
    );
  });
});

describe('primaryCar', () => {
  const garage = [{ id: 'a' }, { id: 'b' }];
  it('is the chosen car while it is still in the garage', () => {
    expect(primaryCar(garage, 'b')).toEqual({ id: 'b' });
  });
  it('falls back to the first car when nothing is chosen, or the choice is gone or not theirs', () => {
    expect(primaryCar(garage, undefined)).toEqual({ id: 'a' });
    expect(primaryCar(garage, 'deleted-or-someone-elses')).toEqual({ id: 'a' });
    expect(primaryCar(garage, { id: 'b' })).toEqual({ id: 'a' });
  });
  it('is nothing for an empty garage', () => {
    expect(primaryCar([], 'a')).toBeNull();
  });
});

describe('photosWithinLimit', () => {
  const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  it('allows up to the limit', () => {
    expect(photosWithinLimit(eight.slice(0, 6), [], 6)).toBe(true);
    expect(photosWithinLimit(eight.slice(0, 7), [], 6)).toBe(false);
  });
  it('lets a car saved with more keep or trim them, but not add', () => {
    expect(photosWithinLimit(eight, eight, 6)).toBe(true);
    expect(photosWithinLimit(eight.slice(1), eight, 6)).toBe(true);
    expect(photosWithinLimit([...eight.slice(1), 'new'], eight, 6)).toBe(false);
  });
});

describe('PART_GROUPS', () => {
  it('puts every part category in exactly one group', () => {
    const grouped = PART_GROUPS.flatMap((g) => [...g.categories]);
    expect([...grouped].sort()).toEqual([...PART_CATEGORIES].sort());
  });
});
