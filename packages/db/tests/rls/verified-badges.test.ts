import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

let member: TestUser;
let friend: TestUser;
let boss: TestUser;
let official: TestUser;

/** What anyone, signed in or not, can see of someone's badge. */
const badgeOf = async (id: string) =>
  (await anon().from('profiles').select('badge, verified_at').eq('id', id).single()).data!;

const give = (to: TestUser, verified: boolean) =>
  boss.client.rpc('set_verified', { p_user_id: to.id, p_verified: verified });

beforeAll(async () => {
  [member, friend, boss, official] = await Promise.all([
    createUser('badge-member'),
    createUser('badge-friend'),
    createUser('badge-boss'),
    createUser('badge-official'),
  ]);
  await admin.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
  await admin.from('profiles').update({ official: true }).eq('id', official.id);
});
afterAll(cleanup);

describe('verified badges', () => {
  it('are not given to someone who has just joined', async () => {
    expect(await badgeOf(member.id)).toEqual({ badge: null, verified_at: null });
  });

  it('cannot be taken by a member, by writing their profile or through the function', async () => {
    const now = new Date().toISOString();
    const own = (patch: object) =>
      member.client
        .from('profiles')
        .update(patch as never)
        .eq('id', member.id);
    // The blue badge and the white badge's switch: no permission.
    for (const patch of [{ verified_at: now }, { official: true }])
      expect((await own(patch)).error?.code, JSON.stringify(patch)).toBe('42501');
    // The column every screen reads is worked out by the database: nobody can write it at all.
    expect((await own({ badge: 'verified' })).error?.code).toBe('428C9');
    // Riding along with a column they may change doesn't get it through.
    expect((await own({ bio: 'Verified, honest.', verified_at: now })).error?.code).toBe('42501');

    for (const who of [member, friend]) {
      const { error } = await who.client.rpc('set_verified', {
        p_user_id: member.id,
        p_verified: true,
      });
      expect(error?.code).toBe('42501');
    }
    const signedOut = await anon().rpc('set_verified', { p_user_id: member.id, p_verified: true });
    expect(signedOut.error?.code).toBe('42501');

    expect(await badgeOf(member.id)).toEqual({ badge: null, verified_at: null });
  });

  it('are given and taken back by a Carza admin, for everyone to see', async () => {
    expect((await give(member, true)).error).toBeNull();
    const first = await badgeOf(member.id);
    expect(first.badge).toBe('verified');
    expect(first.verified_at).not.toBeNull();

    // Giving it again keeps the first date.
    expect((await give(member, true)).error).toBeNull();
    expect(await badgeOf(member.id)).toEqual(first);

    expect((await give(member, false)).error).toBeNull();
    expect(await badgeOf(member.id)).toEqual({ badge: null, verified_at: null });

    // Nobody there to give it to: it says so, rather than reporting a badge given.
    const nobody = await boss.client.rpc('set_verified', {
      p_user_id: randomUUID(),
      p_verified: true,
    });
    expect(nobody.error?.code).toBe('P0002');
  });

  it('show the official account its own badge, whatever a member badge says', async () => {
    expect((await badgeOf(official.id)).badge).toBe('official');
    expect((await give(official, true)).error).toBeNull();
    expect((await badgeOf(official.id)).badge).toBe('official');
    expect((await give(official, false)).error).toBeNull();
    expect((await badgeOf(official.id)).badge).toBe('official');
  });

  it('come with people to follow', async () => {
    expect((await give(member, true)).error).toBeNull();
    // Featured people are listed near the top, so the three are inside the first 50 on a busy database.
    const feature = async (featured: boolean) => {
      for (const who of [member, friend])
        expect(
          (await boss.client.rpc('set_featured', { p_user_id: who.id, p_featured: featured }))
            .error,
        ).toBeNull();
    };
    await feature(true);
    const { data, error } = await boss.client.rpc('suggested_follows', { p_limit: 50 });
    await feature(false);
    expect(error).toBeNull();
    const badge = (who: TestUser) => data!.find((p) => p.id === who.id)?.badge;
    expect(badge(official)).toBe('official');
    expect(badge(member)).toBe('verified');
    expect(badge(friend)).toBeNull();
  });

  it('come with the inbox', async () => {
    expect((await give(member, true)).error).toBeNull();
    const { data: thread, error } = await member.client.rpc('start_direct_conversation', {
      p_user_id: friend.id,
    });
    expect(error).toBeNull();
    expect(
      (await member.client.from('messages').insert({ conversation_id: thread!, body: 'hey' }))
        .error,
    ).toBeNull();

    const { data: forFriend } = await friend.client.rpc('direct_inbox', {});
    expect(forFriend).toHaveLength(1);
    expect(forFriend![0]).toMatchObject({ other_id: member.id, other_badge: 'verified' });
    const { data: forMember } = await member.client.rpc('direct_inbox', {});
    expect(forMember).toHaveLength(1);
    expect(forMember![0]).toMatchObject({ other_id: friend.id, other_badge: null });
  });
});
