import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anon, cleanup, createListing, createUser, type TestUser } from './helpers';

// What a buyer types in the Marketplace search box: how search_listings reads it, more than who may
// read what (it sits here for the fixtures). Every test car's trim carries one made-up word, and every
// search includes it, so the sample cars and other tests' cars never get in the way.
const tag = `t${randomUUID().slice(0, 8)}`;

// Two sellers: a member has at most five cars listed.
let sellers: TestUser[];
const cars: Record<string, string> = {};

/** The names of this test's cars that a typed search finds, in a fixed order. */
async function found(typed: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await anon().rpc('search_listings', {
    p_q: `${tag} ${typed}`,
    p_limit: 48,
    ...extra,
  });
  if (error) throw error;
  const ids = new Set((data ?? []).map((r) => r.listing_id));
  return Object.keys(cars)
    .filter((name) => ids.has(cars[name] ?? ''))
    .sort();
}

beforeAll(async () => {
  sellers = await Promise.all([createUser('searchseller'), createUser('searchseller')]);
  const add = async (
    name: string,
    car: { make: string; model: string; year?: number; trim?: string },
    status: 'active' | 'draft' = 'active',
  ) => {
    const made = await createListing(sellers[Object.keys(cars).length % 2]!, {
      status,
      car: { ...car, trim: [car.trim, tag].filter(Boolean).join(' ') },
    });
    cars[name] = made.listingId;
  };
  // One at a time: a private seller's daily limit is counted per insert.
  await add('sport', { make: 'Land Rover', model: 'Range Rover Sport', year: 2024, trim: 'SV' });
  await add('rangeRover', { make: 'Land Rover', model: 'Range Rover', year: 2021 });
  await add('defender', { make: 'Land Rover', model: 'Defender' });
  await add('ranger', { make: 'Ford', model: 'Ranger' });
  await add('f150', { make: 'Ford', model: 'F-150', year: 2019, trim: 'Lariat' });
  await add('hellcat', { make: 'Dodge', model: 'Challenger', trim: 'SRT Hellcat' });
  await add('huracan', { make: 'Lamborghini', model: 'Huracán', trim: 'EVO' });
  await add('draftSport', { make: 'Land Rover', model: 'Range Rover Sport' }, 'draft');
});
afterAll(cleanup);

describe('search_listings: typed text', () => {
  it('“Range Rover” finds every Range Rover on sale, and nothing else', async () => {
    expect(await found('Range Rover')).toEqual(['rangeRover', 'sport']);
    expect(await found('range rover sport')).toEqual(['sport']);
    // Not the other Land Rovers, not a Ford Ranger, never a draft.
    expect(await found('land rover')).toEqual(['defender', 'rangeRover', 'sport']);
  });

  it('matches the start of each word, in any order and any case', async () => {
    expect(await found('rang')).toEqual(['rangeRover', 'ranger', 'sport']);
    expect(await found('ROVER range')).toEqual(['rangeRover', 'sport']);
    expect(await found('hell')).toEqual(['hellcat']);
    // The middle of a word is not a match: "over" is not "Rover".
    expect(await found('over')).toEqual([]);
  });

  it('reads the year and the trim as part of the name', async () => {
    expect(await found('2019 ford')).toEqual(['f150']);
    expect(await found('2024 range rover sv')).toEqual(['sport']);
    expect(await found('2019 range rover')).toEqual([]);
  });

  it('forgives punctuation, missing spaces and accents', async () => {
    expect(await found('f150')).toEqual(['f150']);
    expect(await found('F-150')).toEqual(['f150']);
    expect(await found('landrover')).toEqual(['defender', 'rangeRover', 'sport']);
    expect(await found('rangerover')).toEqual(['rangeRover', 'sport']);
    expect(await found('huracan')).toEqual(['huracan']);
    expect(await found('Huracán')).toEqual(['huracan']);
    expect(await found('range, rover!')).toEqual(['rangeRover', 'sport']);
  });

  it('works together with the other filters', async () => {
    expect(await found('range rover', { p_year_min: 2023 })).toEqual(['sport']);
  });

  it('reads the first ten words and no more', async () => {
    // The made-up word, eight more that match, and a tenth that doesn't.
    expect(await found(`${'range '.repeat(8)}zzzz`)).toEqual([]);
    // The same with one more "range": "zzzz" is the eleventh word now, and is not read.
    expect(await found(`${'range '.repeat(9)}zzzz`)).toEqual(['rangeRover', 'ranger', 'sport']);
  });

  it('treats text with no letters or digits as no search at all', async () => {
    const count = async (args: Record<string, unknown>) => {
      const { data, error } = await anon().rpc('search_listings', { p_limit: 1, ...args });
      if (error) throw error;
      return data?.[0]?.total_count;
    };
    const all = await count({});
    expect(all).toBeGreaterThan(0);
    expect(await count({ p_q: '' })).toBe(all);
    expect(await count({ p_q: '  -- %_ ' })).toBe(all);
    // Characters that mean something to LIKE or to a regular expression are just punctuation here.
    expect(await found('%')).toEqual(
      Object.keys(cars)
        .filter((n) => n !== 'draftSport')
        .sort(),
    );
    expect(await found('r.nge')).toEqual([]);
  });
});
