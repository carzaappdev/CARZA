import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anon, cleanup, createUser, type TestUser } from './helpers';

let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
});
afterAll(cleanup);

describe('profiles', () => {
  it('are created on signup with a username that does not leak the email', async () => {
    const { data } = await alice.client.from('profiles').select('*').eq('id', alice.id).single();
    expect(data?.display_name).toBe('Test alice');
    expect(data?.role).toBe('user');
    expect(data?.username).toMatch(/^[a-z0-9_]{3,30}$/);
    expect(data?.username).not.toContain(alice.email.split('@')[0]);
  });

  it('are readable by anyone', async () => {
    const { data } = await anon().from('profiles').select('id, username').eq('id', alice.id);
    expect(data).toHaveLength(1);
  });

  it('can be updated by their owner', async () => {
    const { error } = await alice.client.from('profiles').update({ bio: 'Hi' }).eq('id', alice.id);
    expect(error).toBeNull();
  });

  it("can't be updated by someone else", async () => {
    const { data } = await bob.client
      .from('profiles')
      .update({ bio: 'hacked' })
      .eq('id', alice.id)
      .select();
    expect(data).toEqual([]);
  });

  it.each([
    ['a profile photo', 'avatar_path'],
    ['a banner', 'cover_path'],
  ] as const)('take %s from their own folder, and from nowhere else', async (_, column) => {
    // `never`: a key computed from either column's name is, to the types, any key at all.
    const set = (path: string | null) =>
      alice.client
        .from('profiles')
        .update({ [column]: path } as never)
        .eq('id', alice.id);
    const own = `${alice.id}/${randomUUID()}.webp`;
    expect((await set(own)).error).toBeNull();
    // Public, like the rest of a profile.
    const seen = await anon().from('profiles').select('*').eq('id', alice.id).single();
    expect(seen.data?.[column]).toBe(own);
    // Not a picture in someone else's folder, no way out of her own (spelled plainly or encoded), and
    // nothing but a picture an upload gave.
    for (const path of [
      `${bob.id}/${randomUUID()}.webp`,
      `${alice.id}/../${bob.id}/${randomUUID()}.webp`,
      `${alice.id}/%2e%2e/%2e%2e/listing-photos/${randomUUID()}.webp`,
      `${alice.id}/%2E%2E/${bob.id}/${randomUUID()}.webp`,
      `${alice.id}/${randomUUID()}.svg`,
      `${alice.id}/${randomUUID()}.WEBP`,
      `${alice.id}/me.webp`,
      `${own}\n`,
    ]) {
      expect((await set(path)).error?.code, JSON.stringify(path)).toBe('23514');
    }
    // Nobody else can change it or take it off.
    const { data } = await bob.client
      .from('profiles')
      .update({ [column]: null } as never)
      .eq('id', alice.id)
      .select();
    expect(data).toEqual([]);
    expect((await set(null)).error).toBeNull();
  });

  it('let a member frame their own banner, within the frame, for anyone to see', async () => {
    const frame = { cover_x: 0.25, cover_y: 0.75, cover_zoom: 2.5 };
    const read = async () =>
      (
        await anon()
          .from('profiles')
          .select('cover_x, cover_y, cover_zoom')
          .eq('id', alice.id)
          .single()
      ).data;
    // Centred and un-zoomed until its owner says otherwise.
    expect(await read()).toEqual({ cover_x: 0.5, cover_y: 0.5, cover_zoom: 1 });

    expect((await alice.client.from('profiles').update(frame).eq('id', alice.id)).error).toBeNull();
    expect(await read()).toEqual(frame);

    // Outside the photo, or zoomed out past it or in past the limit: refused, and nothing changes.
    for (const bad of [
      { cover_x: -0.01 },
      { cover_x: 1.01 },
      { cover_y: 2 },
      { cover_zoom: 0.99 },
      { cover_zoom: 4.01 },
    ]) {
      const { error } = await alice.client.from('profiles').update(bad).eq('id', alice.id);
      expect(error?.code, JSON.stringify(bad)).toBe('23514');
    }
    // Someone else's banner is not theirs to move.
    const other = await bob.client
      .from('profiles')
      .update({ cover_zoom: 3 })
      .eq('id', alice.id)
      .select('id');
    expect(other.data).toEqual([]);
    expect(await read()).toEqual(frame);
  });

  it("can't have their role changed by the user", async () => {
    const { error } = await alice.client
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', alice.id);
    expect(error?.code).toBe('42501');
  });
});

describe('profile_private', () => {
  it('is readable only by its owner', async () => {
    const own = await alice.client.from('profile_private').select('*').eq('user_id', alice.id);
    expect(own.data).toHaveLength(1);
    const other = await bob.client.from('profile_private').select('*').eq('user_id', alice.id);
    expect(other.data).toEqual([]);
    const pub = await anon().from('profile_private').select('*');
    expect(pub.error?.code).toBe('42501');
  });

  it("can't be modified by someone else", async () => {
    const { data } = await bob.client
      .from('profile_private')
      .update({ postal_code: '00000' })
      .eq('user_id', alice.id)
      .select();
    expect(data).toEqual([]);
  });
});
