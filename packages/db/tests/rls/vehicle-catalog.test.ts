import { describe, expect, it } from 'vitest';
import { getVehicleCatalog } from '../../src/queries/listings';
import { admin, anon } from './helpers';

/** Which of these make and model pairs the catalog a visitor reads does not have. */
async function missingFromCatalog(wanted: [make: string, model: string][]) {
  const { makes, models } = await getVehicleCatalog(anon());
  return wanted.filter(([make, model]) => {
    const id = makes.find((m) => m.name === make)?.id;
    return !models.some((m) => m.make_id === id && m.name === model);
  });
}

describe('the vehicle catalog', () => {
  it('has the cars enthusiasts drive, not only what is in showrooms today', async () => {
    const missing = await missingFromCatalog([
      ['Nissan', 'GT-R'],
      ['Nissan', '370Z'],
      ['Nissan', 'Skyline'],
      ['Mazda', 'RX-7'],
      ['Honda', 'S2000'],
      ['Mitsubishi', 'Lancer Evolution'],
      ['Subaru', 'WRX STI'],
      ['Toyota', 'MR2'],
      ['Dodge', 'Viper'],
      ['Porsche', 'Carrera GT'],
      ['Ferrari', 'F40'],
      ['Lamborghini', 'Murciélago'],
    ]);
    expect(missing).toEqual([]);
  });

  it('has the classics a dealer brings: a Pontiac, a Series 62', async () => {
    // The first dealership's lot had a 1969 Pontiac Firebird and a 1949 Cadillac Series 62. The
    // catalog had no Pontiac at all.
    const missing = await missingFromCatalog([
      ['Pontiac', 'Firebird'],
      ['Pontiac', 'GTO'],
      ['Cadillac', 'Series 62'],
    ]);
    expect(missing).toEqual([]);
  });

  it('is read whole, however long it gets', async () => {
    // The API hands over 1,000 rows at a time at most. Push the list past that and read it again.
    const { data: make } = await admin
      .from('vehicle_makes')
      .select('id')
      .eq('slug', 'acura')
      .single();
    const { count } = await anon()
      .from('vehicle_models')
      .select('id', { count: 'exact', head: true });
    const extra = Array.from({ length: Math.max(0, 1001 - count!) + 25 }, (_, i) => ({
      make_id: make!.id,
      name: `Catalog test ${i}`,
      slug: `catalog-test-${i}`,
    }));
    try {
      expect((await admin.from('vehicle_models').insert(extra)).error).toBeNull();
      const { models } = await getVehicleCatalog(anon());
      expect(models).toHaveLength(count! + extra.length);
      expect(new Set(models.map((m) => m.id)).size).toBe(models.length);
    } finally {
      const tidied = await admin.from('vehicle_models').delete().like('slug', 'catalog-test-%');
      expect(tidied.error).toBeNull();
    }
  });
});
