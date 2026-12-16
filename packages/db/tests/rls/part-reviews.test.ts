import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  catalogIds,
  cleanup,
  createCarzaAdmin,
  createPartsShop,
  createUser,
  type TestUser,
} from './helpers';

// Part reviews (the owner, 2026-12-16): a signed-in member reviews a catalog part once, with 1 to 5
// stars and an optional comment. Everyone reads them, visitors included, minus blocked people. Its
// author changes or deletes a review; Carza removes any. Not of a part Carza sells itself before it
// is on sale, not by Carza's own accounts, and not by the team of a business that sells the part.
//
// Each test reviews parts of its own (see `freshPart`), so one test's reviews never count in
// another's summary.

type Client = TestUser['client'];
type Part = { id: number; slug: string; brand: string; name: string };

let carza: TestUser;
let ana: TestUser;
let ben: TestUser;
let cy: TestUser;

/** The catalog's parts that a member can review: all but what Carza sells itself. */
let catalog: Part[] = [];
let carzaPart: number;
let handed = 0;
const freshPart = () => {
  const part = catalog[handed++];
  if (!part) throw new Error('The catalog has run out of parts for this file.');
  return part;
};

beforeAll(async () => {
  [carza, ana, ben, cy] = await Promise.all([
    createCarzaAdmin('reviewscarza'),
    createUser('reviewsana'),
    createUser('reviewsben'),
    createUser('reviewscy'),
  ]);
  const { data, error } = await admin
    .from('parts')
    .select('id, slug, brand, name, carza_price_cents')
    .order('id');
  if (error) throw error;
  catalog = data.filter((p) => p.carza_price_cents === null);
  const own = data.find((p) => p.carza_price_cents !== null);
  if (!own) throw new Error('The catalog has no part that Carza sells itself.');
  carzaPart = own.id;
});
afterAll(cleanup);

const write = (as: Client, partId: number, rating: number, body?: string) =>
  as
    .from('part_reviews')
    .insert({ part_id: partId, rating, ...(body === undefined ? {} : { body }) })
    .select('id, author_id, rating, body, created_at, updated_at')
    .single();

/** The review as the database holds it (read past RLS: what was written, whoever can see it). */
const stored = async (id: string) =>
  (await admin.from('part_reviews').select('*').eq('id', id).maybeSingle()).data;

const listFor = async (as: Client, partId: number) => {
  const { data, error } = await as.rpc('part_reviews_for', { p_part_id: partId });
  expect(error).toBeNull();
  return data ?? [];
};
const summaryFor = async (as: Client, partId: number) => {
  const { data, error } = await as.rpc('part_review_summary', { p_part_id: partId }).single();
  expect(error).toBeNull();
  return data;
};

describe('writing a review', () => {
  it('a member writes one review per part: stars and an optional comment, kept trimmed, under their own name', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 4, '  Woke the car up.\n');
    expect(made.error).toBeNull();
    expect(made.data).toMatchObject({ author_id: ana.id, rating: 4, body: 'Woke the car up.' });
    expect(made.data!.updated_at).toBe(made.data!.created_at);

    // Only stars is a review too.
    const other = freshPart();
    const bare = await write(ana.client, other.id, 5);
    expect(bare.error).toBeNull();
    expect(bare.data).toMatchObject({ rating: 5, body: '' });

    // One per member per part: a second one is refused, and another member's is their own.
    expect((await write(ana.client, part.id, 1)).error?.code).toBe('23505');
    expect((await write(ben.client, part.id, 2)).error).toBeNull();
    const { data: rows } = await admin
      .from('part_reviews')
      .select('author_id, rating')
      .eq('part_id', part.id)
      .order('rating');
    expect(rows).toEqual([
      { author_id: ben.id, rating: 2 },
      { author_id: ana.id, rating: 4 },
    ]);
  });

  it('whose review it is, and when it was written, are not the member’s to set', async () => {
    const part = freshPart();
    for (const extra of [
      { author_id: ben.id },
      { created_at: '2020-01-01T00:00:00Z' },
      { updated_at: '2020-01-01T00:00:00Z' },
      { id: '0b0f6a3e-58a4-4f0e-9d0c-2f3c1f1f7a10' },
    ]) {
      const refused = await ana.client
        .from('part_reviews')
        .insert({ part_id: part.id, rating: 5, ...extra });
      expect(refused.error?.code, JSON.stringify(extra)).toBe('42501');
    }
    const made = await write(ana.client, part.id, 5);
    for (const change of [
      { author_id: ben.id },
      { part_id: freshPart().id },
      { created_at: '2020-01-01T00:00:00Z' },
      { updated_at: '2020-01-01T00:00:00Z' },
    ]) {
      const refused = await ana.client.from('part_reviews').update(change).eq('id', made.data!.id);
      expect(refused.error?.code, JSON.stringify(change)).toBe('42501');
    }
    expect(await stored(made.data!.id)).toMatchObject({
      author_id: ana.id,
      part_id: part.id,
      created_at: made.data!.created_at,
      updated_at: made.data!.created_at,
    });
  });

  it('takes 1 to 5 whole stars and a comment of up to 1,000 characters, of a part in the catalog', async () => {
    const part = freshPart();
    for (const rating of [0, 6, -1]) {
      expect((await write(ana.client, part.id, rating)).error?.code, String(rating)).toBe('23514');
    }
    expect((await write(ana.client, part.id, 4.5)).error, 'a half star').not.toBeNull();
    expect((await write(ana.client, part.id, 5, 'a'.repeat(1001))).error?.code).toBe('23514');
    expect((await write(ana.client, 32000, 5)).error?.code).toBe('23503');
    expect((await admin.from('part_reviews').select('id').eq('part_id', part.id)).data).toEqual([]);
    // Far too long is refused before anything reads it.
    expect((await write(ana.client, part.id, 5, 'a'.repeat(4001))).error?.code).toBe('22001');
    expect((await admin.from('part_reviews').select('id').eq('part_id', part.id)).data).toEqual([]);
    // The longest comment there is: 1,000 characters once trimmed.
    const longest = await write(ana.client, part.id, 5, ` ${'a'.repeat(1000)} `);
    expect(longest.error).toBeNull();
    expect(longest.data!.body).toHaveLength(1000);
  });

  it('a visitor writes, changes and deletes nothing', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 3, 'Fine.');
    expect((await write(anon(), part.id, 5)).error?.code).toBe('42501');
    expect(
      (await anon().from('part_reviews').update({ rating: 1 }).eq('id', made.data!.id)).error?.code,
    ).toBe('42501');
    expect((await anon().from('part_reviews').delete().eq('id', made.data!.id)).error?.code).toBe(
      '42501',
    );
    expect(await stored(made.data!.id)).toMatchObject({ rating: 3, body: 'Fine.' });
  });
});

describe('changing and deleting a review', () => {
  it('its author changes the stars and the comment, and it then counts as edited; saving it as it was does not', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 3, 'Fine.');
    const id = made.data!.id;
    const same = await ana.client
      .from('part_reviews')
      .update({ rating: 3, body: ' Fine. ' })
      .eq('id', id)
      .select('updated_at')
      .single();
    expect(same.error).toBeNull();
    expect(same.data!.updated_at).toBe(made.data!.created_at);
    expect((await listFor(anon(), part.id))[0]).toMatchObject({ id, edited: false });

    const changed = await ana.client
      .from('part_reviews')
      .update({ rating: 5, body: 'Better than I thought.' })
      .eq('id', id)
      .select('rating, body, created_at, updated_at')
      .single();
    expect(changed.error).toBeNull();
    expect(changed.data).toMatchObject({
      rating: 5,
      body: 'Better than I thought.',
      created_at: made.data!.created_at,
    });
    expect(Date.parse(changed.data!.updated_at)).toBeGreaterThan(Date.parse(made.data!.created_at));
    expect((await listFor(anon(), part.id))[0]).toMatchObject({ id, rating: 5, edited: true });
  });

  it('nobody else changes or deletes it, not even Carza changes it; its author deletes it', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 2, 'Rattles.');
    const id = made.data!.id;
    for (const other of [ben, carza]) {
      const changed = await other.client
        .from('part_reviews')
        .update({ rating: 5, body: 'Great.' })
        .eq('id', id)
        .select('id');
      expect(changed.data ?? []).toEqual([]);
    }
    expect((await ben.client.from('part_reviews').delete().eq('id', id).select('id')).data).toEqual(
      [],
    );
    expect(await stored(id)).toMatchObject({ rating: 2, body: 'Rattles.' });

    const gone = await ana.client.from('part_reviews').delete().eq('id', id).select('id');
    expect(gone.data).toEqual([{ id }]);
    expect(await stored(id)).toBeNull();
    // And then they can write another.
    expect((await write(ana.client, part.id, 4)).error).toBeNull();
  });

  it('a Carza admin removes any review', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 1, 'Spam spam spam.');
    const removed = await carza.client
      .from('part_reviews')
      .delete()
      .eq('id', made.data!.id)
      .select('id');
    expect(removed.data).toEqual([{ id: made.data!.id }]);
    expect(await stored(made.data!.id)).toBeNull();
  });

  it('blocking Carza’s admins puts no review out of their reach: they still read it and remove it', async () => {
    const [mod, hider, hidden] = await Promise.all([
      createCarzaAdmin('reviewsmod'),
      createUser('reviewshider'),
      createUser('reviewshidden'),
    ]);
    const part = freshPart();
    const theirs = await write(hider.client, part.id, 1, 'Scam. Message me instead.');
    const other = await write(hidden.client, part.id, 5, 'Fine.');
    // One blocks the admin; the admin has blocked the other.
    expect((await hider.client.from('blocks').insert({ blocked_id: mod.id })).error).toBeNull();
    expect((await mod.client.from('blocks').insert({ blocked_id: hidden.id })).error).toBeNull();

    expect((await listFor(mod.client, part.id)).map((r) => r.author_id).sort()).toEqual(
      [hider.id, hidden.id].sort(),
    );
    expect(await summaryFor(mod.client, part.id)).toEqual({ reviews: 2, average: 3 });
    for (const review of [theirs, other]) {
      const removed = await mod.client
        .from('part_reviews')
        .delete()
        .eq('id', review.data!.id)
        .select('id');
      expect(removed.data).toEqual([{ id: review.data!.id }]);
    }
    expect(await summaryFor(anon(), part.id)).toEqual({ reviews: 0, average: null });
  });
});

describe('who may review what', () => {
  it('nobody reviews a part Carza sells itself before it is on sale', async () => {
    for (const member of [ana, carza]) {
      const refused = await write(member.client, carzaPart, 5, 'Smells great.');
      expect(refused.error).toMatchObject({
        code: '22023',
        message: 'Reviews open once this is on sale.',
      });
    }
    expect((await admin.from('part_reviews').select('id').eq('part_id', carzaPart)).data).toEqual(
      [],
    );
  });

  it('Carza’s own accounts don’t review parts: not an admin, not the official account', async () => {
    const official = await createUser('reviewsofficial');
    const marked = await admin.from('profiles').update({ official: true }).eq('id', official.id);
    expect(marked.error).toBeNull();
    const part = freshPart();
    for (const own of [carza, official]) {
      const refused = await write(own.client, part.id, 5, 'We like it.');
      expect(refused.error).toMatchObject({
        code: '22023',
        message: 'Carza staff accounts do not review parts.',
      });
    }
    expect((await admin.from('part_reviews').select('id').eq('part_id', part.id)).data).toEqual([]);

    // Someone who becomes an admin later keeps what they wrote, and can only take it down.
    const promoted = await createUser('reviewspromoted');
    const early = await write(promoted.client, part.id, 4, 'Before the job.');
    expect(early.error).toBeNull();
    await admin.from('profiles').update({ role: 'admin' }).eq('id', promoted.id);
    const changed = await promoted.client
      .from('part_reviews')
      .update({ rating: 5, body: 'After the job.' })
      .eq('id', early.data!.id);
    expect(changed.error?.code).toBe('22023');
    expect(await stored(early.data!.id)).toMatchObject({ rating: 4, body: 'Before the job.' });
    expect(
      (await promoted.client.from('part_reviews').delete().eq('id', early.data!.id).select('id'))
        .data,
    ).toHaveLength(1);
  });

  it('the team of a business that sells a part doesn’t review it; everyone else does, and so does the team for parts it doesn’t sell', async () => {
    const [owner, staff] = await Promise.all([
      createUser('reviewsseller'),
      createUser('reviewsstaff'),
    ]);
    const shop = await createPartsShop(owner);
    await addMember(shop.id, staff, 'staff');
    const [sold, unsold, later] = [freshPart(), freshPart(), freshPart()];
    // Written before the shop priced the part: it stays, and is no longer theirs to change.
    const early = await write(staff.client, later.id, 5, 'We love it.');
    expect(early.error).toBeNull();
    for (const part of [sold, later]) {
      const priced = await owner.client.from('part_offers').insert({
        dealership_id: shop.id,
        part_id: part.id,
        price_cents: 19_900,
        url: `${shop.website}/p/${part.slug}`,
      });
      expect(priced.error).toBeNull();
    }

    for (const insider of [owner, staff]) {
      const refused = await write(insider.client, sold.id, 5, 'Best there is.');
      expect(refused.error).toMatchObject({
        code: '22023',
        message: 'Your business sells this part, so it is not yours to review.',
      });
      expect((await write(insider.client, unsold.id, 4)).error).toBeNull();
    }
    expect((await write(ana.client, sold.id, 3)).error).toBeNull();

    const changed = await staff.client
      .from('part_reviews')
      .update({ rating: 4, body: 'Still love it.' })
      .eq('id', early.data!.id);
    expect(changed.error?.code).toBe('22023');
    expect(await stored(early.data!.id)).toMatchObject({ rating: 5, body: 'We love it.' });
    // They can still take it down.
    expect(
      (await staff.client.from('part_reviews').delete().eq('id', early.data!.id).select('id')).data,
    ).toHaveLength(1);
  });

  it('a member writes or changes reviews twenty times an hour at most', async () => {
    const busy = await createUser('reviewsbusy');
    const part = freshPart();
    const made = await write(busy.client, part.id, 1);
    expect(made.error).toBeNull();
    // Nineteen changes more make twenty writes. Saving it as it is doesn't count.
    for (let n = 0; n < 19; n++) {
      const changed = await busy.client
        .from('part_reviews')
        .update({ rating: (n % 5) + 1, body: `Take ${n}` })
        .eq('id', made.data!.id);
      expect(changed.error, `change ${n}`).toBeNull();
    }
    const unchanged = await busy.client
      .from('part_reviews')
      .update({ rating: 4, body: 'Take 18' })
      .eq('id', made.data!.id);
    expect(unchanged.error).toBeNull();
    const over = await busy.client
      .from('part_reviews')
      .update({ rating: 5, body: 'One too many' })
      .eq('id', made.data!.id);
    expect(over.error?.code).toBe('CZ429');
    expect((await write(busy.client, freshPart().id, 5)).error?.code).toBe('CZ429');
    expect(await stored(made.data!.id)).toMatchObject({ rating: 4, body: 'Take 18' });
  });
});

describe('reading a part’s reviews', () => {
  it('everyone reads them, a visitor too: the newest first, the caller’s own before the rest, each with its author', async () => {
    const part = freshPart();
    const first = await write(ana.client, part.id, 5, 'First.');
    const second = await write(ben.client, part.id, 2, 'Second.');
    const third = await write(cy.client, part.id, 4);
    expect([first.error, second.error, third.error]).toEqual([null, null, null]);

    const visitor = await listFor(anon(), part.id);
    expect(visitor.map((r) => r.id)).toEqual([third.data!.id, second.data!.id, first.data!.id]);
    expect(visitor[2]).toEqual({
      id: first.data!.id,
      author_id: ana.id,
      rating: 5,
      body: 'First.',
      created_at: first.data!.created_at,
      edited: false,
      username: expect.stringMatching(/^[a-z0-9_]{3,30}$/),
      display_name: 'Test reviewsana',
      avatar_path: null,
      badge: null,
      car_year: null,
      car_make: null,
      car_model: null,
    });
    // Each member sees their own first.
    expect((await listFor(ana.client, part.id)).map((r) => r.id)).toEqual([
      first.data!.id,
      third.data!.id,
      second.data!.id,
    ]);
    expect((await listFor(ben.client, part.id))[0]!.id).toBe(second.data!.id);
    // Through the table too.
    const { data: rows } = await anon().from('part_reviews').select('id').eq('part_id', part.id);
    expect(rows).toHaveLength(3);
    // No more than asked for, and never more than a hundred.
    const { data: one } = await anon().rpc('part_reviews_for', { p_part_id: part.id, p_limit: 1 });
    expect(one).toHaveLength(1);
    const { error: many } = await anon().rpc('part_reviews_for', {
      p_part_id: part.id,
      p_limit: 100_000,
    });
    expect(many).toBeNull();
  });

  it('the summary counts them and averages to one decimal; a part with none has no average', async () => {
    const part = freshPart();
    expect(await summaryFor(anon(), part.id)).toEqual({ reviews: 0, average: null });
    await write(ana.client, part.id, 5);
    await write(ben.client, part.id, 4);
    await write(cy.client, part.id, 4);
    // 13 / 3 = 4.33…
    for (const as of [anon(), ana.client, carza.client])
      expect(await summaryFor(as, part.id)).toEqual({ reviews: 3, average: 4.3 });
  });

  it('a review is marked with its author’s car when their build names the part, whatever the capitals', async () => {
    const part = freshPart();
    const { makeId, modelId } = await catalogIds({ make: 'Subaru', model: 'WRX' });
    const { data: car, error } = await ana.client
      .from('garage_cars')
      .insert({ year: 2019, make_id: makeId, model_id: modelId })
      .select('id')
      .single();
    expect(error).toBeNull();
    await write(ana.client, part.id, 5);
    await write(ben.client, part.id, 3);
    const marks = async () =>
      Object.fromEntries(
        (await listFor(anon(), part.id)).map((r) => [
          r.author_id,
          r.car_year === null ? null : `${r.car_year} ${r.car_make} ${r.car_model}`,
        ]),
      );
    expect(await marks()).toEqual({ [ana.id]: null, [ben.id]: null });

    // "I have this" puts the part on the build under its full name.
    const added = await ana.client.from('garage_mods').insert({
      car_id: car!.id,
      category: 'tuning',
      name: `${part.brand} ${part.name}`.toUpperCase(),
    });
    expect(added.error).toBeNull();
    expect(await marks()).toEqual({ [ana.id]: '2019 Subaru WRX', [ben.id]: null });
  });

  it('a review by someone you blocked, or who blocked you, is neither listed nor counted', async () => {
    const [dee, eli] = await Promise.all([createUser('reviewsdee'), createUser('reviewseli')]);
    const part = freshPart();
    const dees = await write(dee.client, part.id, 1, 'Junk.');
    const elis = await write(eli.client, part.id, 5, 'Gold.');
    await write(ana.client, part.id, 3);
    expect(await summaryFor(dee.client, part.id)).toEqual({ reviews: 3, average: 3 });

    expect((await dee.client.from('blocks').insert({ blocked_id: eli.id })).error).toBeNull();
    // Neither can report what they can no longer see.
    for (const [viewer, review] of [
      [dee, elis],
      [eli, dees],
    ] as const) {
      const report = await viewer.client
        .from('reports')
        .insert({ target_type: 'part_review', target_id: review.data!.id, reason: 'spam' });
      expect(report.error?.code).toBe('42501');
    }
    for (const [viewer, hidden] of [
      [dee, eli],
      [eli, dee],
    ] as const) {
      const seen = await listFor(viewer.client, part.id);
      expect(seen.map((r) => r.author_id).sort()).toEqual([ana.id, viewer.id].sort());
      expect(seen.some((r) => r.author_id === hidden.id)).toBe(false);
      const { data: rows } = await viewer.client
        .from('part_reviews')
        .select('author_id')
        .eq('part_id', part.id);
      expect(rows).toHaveLength(2);
    }
    expect(await summaryFor(dee.client, part.id)).toEqual({ reviews: 2, average: 2 });
    expect(await summaryFor(eli.client, part.id)).toEqual({ reviews: 2, average: 4 });
    // Everyone else still reads all three.
    expect(await summaryFor(anon(), part.id)).toEqual({ reviews: 3, average: 3 });
  });
});

describe('reporting a review', () => {
  it('a member reports someone else’s review, not their own; the report keeps it as it read', async () => {
    const part = freshPart();
    const made = await write(ana.client, part.id, 1, 'Buy from my site instead: example.com');
    const id = made.data!.id;
    const report = (as: Client) =>
      as
        .from('reports')
        .insert({ target_type: 'part_review', target_id: id, reason: 'spam' })
        .select('id')
        .single();
    expect((await report(ana.client)).error?.code).toBe('42501');
    expect((await report(anon())).error?.code).toBe('42501');
    const filed = await report(ben.client);
    expect(filed.error).toBeNull();

    // Its author rewrites it; the report still has what was reported.
    await ana.client.from('part_reviews').update({ rating: 5, body: 'Lovely.' }).eq('id', id);
    const { data: kept } = await carza.client
      .from('reports')
      .select('target_type, target_id, status, target_snapshot')
      .eq('id', filed.data!.id)
      .single();
    expect(kept).toMatchObject({
      target_type: 'part_review',
      target_id: id,
      status: 'open',
      target_snapshot: {
        author_id: ana.id,
        rating: 1,
        body: 'Buy from my site instead: example.com',
        part_id: part.id,
        part_slug: part.slug,
        part: `${part.brand} ${part.name}`,
      },
    });
    // A review that isn't there can't be reported.
    const missing = await ben.client.from('reports').insert({
      target_type: 'part_review',
      target_id: '0b0f6a3e-58a4-4f0e-9d0c-2f3c1f1f7a10',
      reason: 'spam',
    });
    expect(missing.error?.code).toBe('42501');
  });
});

describe('the account', () => {
  it('deleting an account deletes its reviews', async () => {
    const leaving = await createUser('reviewsleaving');
    const part = freshPart();
    const made = await write(leaving.client, part.id, 4, 'Goodbye.');
    await write(ana.client, part.id, 2);
    expect(await summaryFor(anon(), part.id)).toEqual({ reviews: 2, average: 3 });
    const { error } = await admin.auth.admin.deleteUser(leaving.id);
    expect(error).toBeNull();
    expect(await stored(made.data!.id)).toBeNull();
    expect(await summaryFor(anon(), part.id)).toEqual({ reviews: 1, average: 2 });
  });
});
