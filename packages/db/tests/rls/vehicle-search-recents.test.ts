import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// Recent car searches on the Marketplace's search screen: one row per member (vehicle_search_recents),
// which only that member reads and writes, five searches at most, and a limit on how often it changes.

const search = (n: number) => ({
  id: `s${n}`,
  label: `Search ${n}`,
  extraFilters: 0,
  params: `q=car${n}`,
});
const list = (count: number) => Array.from({ length: count }, (_, i) => search(i));

let owner: TestUser;
let other: TestUser;

beforeAll(async () => {
  [owner, other] = await Promise.all([createUser('recents-owner'), createUser('recents-other')]);
});
afterAll(cleanup);

const save = (user: TestUser, searches: unknown, userId = user.id) =>
  user.client
    .from('vehicle_search_recents')
    .upsert({ user_id: userId, searches: searches as never }, { onConflict: 'user_id' });

describe('vehicle_search_recents', () => {
  it('a member keeps, changes and clears their own list, and the server stamps the time', async () => {
    expect((await save(owner, list(2))).error).toBeNull();
    const before = await owner.client
      .from('vehicle_search_recents')
      .select('searches, updated_at')
      .single();
    expect(before.error).toBeNull();
    expect(before.data?.searches).toEqual(list(2));

    // A time from the member is not kept: the server's is.
    const { error } = await owner.client
      .from('vehicle_search_recents')
      .update({ searches: [search(9)], updated_at: '2001-01-01T00:00:00Z' })
      .eq('user_id', owner.id);
    expect(error).toBeNull();
    const after = await owner.client
      .from('vehicle_search_recents')
      .select('searches, updated_at')
      .single();
    expect(after.data?.searches).toEqual([search(9)]);
    expect(new Date(after.data?.updated_at ?? 0).getFullYear()).toBeGreaterThan(2001);

    expect((await save(owner, [])).error).toBeNull();
    const cleared = await owner.client.from('vehicle_search_recents').select('searches').single();
    expect(cleared.data?.searches).toEqual([]);
  });

  it('no one else reads or changes a member’s list, and visitors have none', async () => {
    await save(owner, list(1));
    const seen = await other.client.from('vehicle_search_recents').select('user_id');
    expect(seen.error).toBeNull();
    expect(seen.data?.map((row) => row.user_id)).not.toContain(owner.id);

    // Writing a row in someone else's name is refused; changing or deleting theirs touches nothing.
    expect((await save(other, list(1), owner.id)).error?.code).toBe('42501');
    const changed = await other.client
      .from('vehicle_search_recents')
      .update({ searches: [] })
      .eq('user_id', owner.id)
      .select('user_id');
    expect(changed.data).toEqual([]);
    const deleted = await other.client
      .from('vehicle_search_recents')
      .delete()
      .eq('user_id', owner.id)
      .select('user_id');
    expect(deleted.data).toEqual([]);
    const still = await owner.client.from('vehicle_search_recents').select('searches').single();
    expect(still.data?.searches).toEqual(list(1));

    const visitor = anon();
    const read = await visitor.from('vehicle_search_recents').select('user_id');
    expect(read.error?.code).toBe('42501');
    const wrote = await visitor
      .from('vehicle_search_recents')
      .insert({ user_id: owner.id, searches: [] });
    expect(wrote.error?.code).toBe('42501');
  });

  it('holds five searches at most, as a list, and nothing huge', async () => {
    expect((await save(owner, list(5))).error).toBeNull();
    expect((await save(owner, list(6))).error?.code).toBe('23514');
    expect((await save(owner, { searches: list(1) })).error?.code).toBe('23514');
    const huge = [{ ...search(1), params: 'x'.repeat(17_000) }];
    expect((await save(owner, huge)).error?.code).toBe('23514');
  });

  it('goes with the account', async () => {
    const leaving = await createUser('recents-leaving');
    expect((await save(leaving, list(1))).error).toBeNull();
    await admin.auth.admin.deleteUser(leaving.id);
    const { data } = await admin
      .from('vehicle_search_recents')
      .select('user_id')
      .eq('user_id', leaving.id);
    expect(data).toEqual([]);
  });

  it('changes 120 times an hour at most', async () => {
    const busy = await createUser('recents-busy');
    let refused: string | undefined;
    for (let i = 0; i < 121 && !refused; i++) {
      const { error } = await save(busy, [search(i)]);
      if (error) refused = `${i}:${error.code}`;
    }
    expect(refused).toBe('120:CZ429');

    // At the limit, writing in someone else's name is refused the same way whether or not they
    // have a list: it never says which.
    const listless = await createUser('recents-listless');
    expect((await save(busy, [search(1)], owner.id)).error?.code).toBe('42501');
    expect((await save(busy, [search(1)], listless.id)).error?.code).toBe('42501');
  });
});
