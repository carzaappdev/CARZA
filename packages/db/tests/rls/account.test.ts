import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  alice = await createUser('alice');
  bob = await createUser('bob');
});
afterAll(cleanup);

describe('delete_my_account', () => {
  it("can't be called signed out", async () => {
    const { error } = await anon().rpc('delete_my_account');
    expect(error).not.toBeNull();
  });

  it('deletes only the caller, and everything they own, cleanly', async () => {
    const { data: bobPost, error: postError } = await bob.client
      .from('posts')
      .insert({ body: 'Bob’s build' })
      .select('id')
      .single();
    expect(postError).toBeNull();
    const { error: aliceError } = await alice.client.from('posts').insert({ body: 'Alice’s car' });
    expect(aliceError).toBeNull();
    expect(
      (await alice.client.from('post_likes').insert({ post_id: bobPost!.id })).error,
    ).toBeNull();
    expect((await alice.client.from('follows').insert({ followee_id: bob.id })).error).toBeNull();
    expect((await bob.client.from('follows').insert({ followee_id: alice.id })).error).toBeNull();
    expect((await alice.client.from('blocks').insert({ blocked_id: bob.id })).error).toBeNull();

    const { error } = await alice.client.rpc('delete_my_account');
    expect(error).toBeNull();

    const { data: authUser } = await admin.auth.admin.getUserById(alice.id);
    expect(authUser.user).toBeNull();
    const { data: profiles } = await admin.from('profiles').select('id').eq('id', alice.id);
    expect(profiles).toEqual([]);
    const { data: posts } = await admin.from('posts').select('id').eq('author_id', alice.id);
    expect(posts).toEqual([]);
    const { data: follows } = await admin
      .from('follows')
      .select('follower_id')
      .or(`follower_id.eq.${alice.id},followee_id.eq.${alice.id}`);
    expect(follows).toEqual([]);

    // Bob is untouched, and the like Alice left is gone from his count.
    const { data: bobProfile } = await admin.from('profiles').select('id').eq('id', bob.id);
    expect(bobProfile).toHaveLength(1);
    const { data: post } = await admin
      .from('posts')
      .select('like_count')
      .eq('id', bobPost!.id)
      .single();
    expect(post?.like_count).toBe(0);
  });

  it('forgets the emails Carza sent them and their place on the waitlist, and nobody else’s', async () => {
    const [carol, dave] = await Promise.all([createUser('carol'), createUser('dave')]);
    const note = (to: TestUser, owner: TestUser | null, status = 'sent') => ({
      kind: 'test_note',
      to_address: to.email,
      user_id: owner?.id ?? null,
      subject: 'A note',
      status,
    });
    const logged = await admin.from('email_log').insert([
      // To Carol's account, and to her address from before she joined (an invitation, say).
      note(carol, carol),
      note(carol, null),
      // Her address once bounced: kept, so Carza doesn't write to it again.
      note(carol, carol, 'bounced'),
      // Dave's own email, and one of Dave's that went to what is now Carol's address.
      note(dave, dave),
      note(carol, dave),
    ]);
    expect(logged.error).toBeNull();
    const listed = await admin
      .from('waitlist_signups')
      .insert(
        [carol, dave].map((u) => ({
          email: u.email,
          first_name: 'Rls',
          sender_hash: 'a'.repeat(64),
        })),
      );
    expect(listed.error).toBeNull();

    expect((await carol.client.rpc('delete_my_account')).error).toBeNull();

    const emails = async (u: TestUser) =>
      (
        await admin
          .from('email_log')
          .select('status, user_id')
          .eq('to_address', u.email)
          .order('status')
      ).data;
    const waiting = async (u: TestUser) =>
      (await admin.from('waitlist_signups').select('id').eq('email', u.email)).data;
    // What is left at Carol's address: the bounce (with no account on it) and Dave's row.
    expect(await emails(carol)).toEqual([
      { status: 'bounced', user_id: null },
      { status: 'sent', user_id: dave.id },
    ]);
    expect(await waiting(carol)).toEqual([]);
    expect(await emails(dave)).toHaveLength(1);
    expect(await waiting(dave)).toHaveLength(1);

    await admin.from('email_log').delete().in('to_address', [carol.email, dave.email]);
    await admin.from('waitlist_signups').delete().eq('email', dave.email);
  });
});
