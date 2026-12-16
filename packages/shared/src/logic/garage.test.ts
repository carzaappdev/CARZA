import { describe, expect, it } from 'vitest';
import {
  PART_CATEGORIES,
  PART_GROUPS,
  carTags,
  carTitle,
  fitmentLabel,
  partFitLine,
  partSearchUrl,
  partsStore,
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
  it('searches for the part alone when no car is picked', () => {
    expect(partSearchUrl(null, 'COBB Accessport')).toBe(
      'https://www.google.com/search?tbm=shop&q=COBB%20Accessport',
    );
  });
});

describe('partFitLine', () => {
  const line = (
    makeId: number | null,
    modelId: number | null,
    yearFrom: number | null = null,
    yearTo: number | null = null,
  ) => ({ makeId, modelId, make: null, model: null, yearFrom, yearTo });
  const wrx = { makeId: 1, modelId: 10, year: 2019, make: 'Subaru', model: 'WRX' };
  const listed = { fit: 'model', line: 'Listed for your 2019 Subaru WRX' };
  const make = { fit: 'make', line: 'Listed for your Subaru' };
  const notListed = { fit: null, line: 'Not listed for your 2019 Subaru WRX' };

  it('is the most specific line that covers the car, in any order', () => {
    expect(partFitLine([line(null, null), line(1, null), line(1, 10)], wrx)).toEqual(listed);
    expect(partFitLine([line(1, 10), line(null, null)], wrx)).toEqual(listed);
    expect(partFitLine([line(1, null), line(null, null)], wrx)).toEqual(make);
    expect(partFitLine([line(null, null), line(1, null)], wrx)).toEqual(make);
    expect(partFitLine([line(null, null)], wrx)).toEqual({
      fit: 'universal',
      line: 'Fits any car',
    });
  });
  it('says so where no line covers the car', () => {
    expect(partFitLine([], wrx)).toEqual(notListed);
    expect(partFitLine([line(2, null), line(1, 11)], wrx)).toEqual(notListed);
  });
  it('keeps to the years of a line, ends included', () => {
    expect(partFitLine([line(1, 10, 2015, 2019)], wrx)).toEqual(listed);
    expect(partFitLine([line(1, 10, 2019, null)], wrx)).toEqual(listed);
    expect(partFitLine([line(1, 10, 2020, null)], wrx)).toEqual(notListed);
    expect(partFitLine([line(1, 10, null, 2018)], wrx)).toEqual(notListed);
    // A model line for other years doesn't hide the make line that does cover the car.
    expect(partFitLine([line(1, 10, 2022, null), line(1, null, 2015, 2021)], wrx)).toEqual(make);
  });
  it('gives an any-car line its years, so it claims no more than the list', () => {
    const newer = { fit: 'universal', line: 'Fits any car, 1996 and newer' };
    expect(partFitLine([line(null, null, 1996)], wrx)).toEqual(newer);
    expect(partFitLine([line(null, null, 1996)], { ...wrx, year: 1990 })).toEqual({
      fit: null,
      line: 'Not listed for your 1990 Subaru WRX',
    });
  });
  it('with no car, speaks only for a part listed for any car', () => {
    expect(partFitLine([line(1, 10), line(1, null)], null)).toEqual({ fit: null, line: null });
    expect(partFitLine([line(1, 10), line(null, null)], null)).toEqual({
      fit: 'universal',
      line: 'Fits any car',
    });
    expect(partFitLine([line(null, null, 2000)], null)).toEqual({
      fit: 'universal',
      line: 'Fits any car, 2000 and newer',
    });
  });
});

describe('fitmentLabel', () => {
  const base = {
    makeId: 1,
    modelId: 10,
    make: 'Subaru',
    model: 'WRX',
    yearFrom: null,
    yearTo: null,
  };
  const anyCar = { ...base, makeId: null, modelId: null, make: null, model: null };
  it('names the model, the make or any car', () => {
    expect(fitmentLabel(base)).toBe('Subaru WRX');
    expect(fitmentLabel({ ...base, modelId: null, model: null })).toBe('Any Subaru');
    expect(fitmentLabel(anyCar)).toBe('Any car');
  });
  it('adds the years where the line has them', () => {
    expect(fitmentLabel({ ...base, yearFrom: 2015, yearTo: 2021 })).toBe('Subaru WRX, 2015–2021');
    expect(fitmentLabel({ ...base, yearFrom: 2019, yearTo: 2019 })).toBe('Subaru WRX, 2019');
    expect(fitmentLabel({ ...base, yearFrom: 2022 })).toBe('Subaru WRX, 2022 and newer');
    expect(fitmentLabel({ ...base, modelId: null, model: null, yearTo: 2014 })).toBe(
      'Any Subaru, up to 2014',
    );
    expect(fitmentLabel({ ...anyCar, yearFrom: 1996 })).toBe('Any car, 1996 and newer');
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

describe('partsStore', () => {
  const catalog = [
    { id: 1, category: 'tuning', name: 'Accessport' },
    { id: 2, category: 'care', name: 'Car wash' },
    { id: 3, category: 'suspension', name: 'Sway bars' },
    { id: 4, category: 'electronics', name: 'Dash cam' },
    { id: 5, category: 'intake_exhaust', name: 'Cat-back for another car' },
  ] as const;
  const matched = [
    { id: 3, fit: 'make', installed: false },
    { id: 1, fit: 'model', installed: true },
    { id: 2, fit: 'universal', installed: false },
    { id: 4, fit: 'universal', installed: false },
  ] as const;

  it('features what is listed for the car, its model before its make, never what fits any car', () => {
    const { featured } = partsStore(catalog, matched);
    expect(featured.map((p) => [p.id, p.fit, p.installed])).toEqual([
      [1, 'model', true],
      [3, 'make', false],
    ]);
  });

  it('puts every catalog part on exactly one shelf, in the groups’ order', () => {
    const { shelves } = partsStore(catalog, matched);
    expect(shelves.map((s) => [s.group.slug, s.parts.map((p) => p.id)])).toEqual([
      ['performance', [1, 3, 5]],
      ['maintenance', [2]],
      ['accessories', [4]],
    ]);
    expect(shelves.flatMap((s) => s.parts)).toHaveLength(catalog.length);
  });

  it('says on the shelf how each part fits the car, and nothing for parts listed for other cars', () => {
    const shelf = partsStore(catalog, matched).shelves[0]?.parts ?? [];
    expect(shelf.map((p) => p.fit)).toEqual(['model', 'make', undefined]);
  });

  it('features nothing without a car, and keeps the featured row short', () => {
    expect(partsStore(catalog).featured).toEqual([]);
    expect(partsStore(catalog).shelves.flatMap((s) => s.parts.map((p) => p.fit))).toEqual(
      catalog.map(() => undefined),
    );
    expect(partsStore(catalog, matched, 1).featured.map((p) => p.id)).toEqual([1]);
  });
});
