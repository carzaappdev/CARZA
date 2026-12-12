import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser } from './helpers';

// People choose their @username when they join (Mahdy, 2026-12-12). One per account, and no two
// accounts share one. The Join form asks whether a name is free before it makes the account; the
// sign-up itself takes the name asked for when it can be had, and never fails over one that can't.

const joined: string[] = [];
afterAll(async () => {
  for (const id of joined.splice(0)) await admin.auth.admin.deleteUser(id);
  await cleanup();
});

/** A username nobody has. */
const unused = (label: string) => `${label}_${randomUUID().slice(0, 8)}`;

/**
 * Joins the way the form does, with what was asked for travelling with the sign-up, and gives back
 * what the profile got.
 */
async function join(asked: Record<string, unknown>) {
  const { data, error } = await admin.auth.admin.createUser({
    email: `join-${randomUUID().slice(0, 8)}@rls.test`,
    password: `pw-${randomUUID()}`,
    email_confirm: true,
    user_metadata: asked,
  });
  if (error || !data.user) throw error ?? new Error('sign-up failed');
  joined.push(data.user.id);
  const { data: profile } = await admin
    .from('profiles')
    .select('username, display_name')
    .eq('id', data.user.id)
    .single();
  if (!profile) throw new Error('the new account has no profile');
  return profile;
}

/** What the sign-up makes up for "Sam Rivera" when it can't use what was asked for. */
const madeUpForSam = /^samrivera_[0-9a-f]{6}$/;

describe('choosing a username when joining', () => {
  it('gives the account the username it asked for', async () => {
    const wanted = unused('join');
    expect(await join({ display_name: 'Sam Rivera', username: wanted })).toEqual({
      username: wanted,
      display_name: 'Sam Rivera',
    });
  });

  it('reads capitals and stray spaces as the same username', async () => {
    const wanted = unused('join');
    const got = await join({ display_name: 'Sam Rivera', username: `  ${wanted.toUpperCase()} ` });
    expect(got.username).toBe(wanted);
  });

  it('never gives one username to two accounts: the second gets a made-up one', async () => {
    const wanted = unused('join');
    expect((await join({ display_name: 'First In', username: wanted })).username).toBe(wanted);
    const second = await join({ display_name: 'Sam Rivera', username: wanted });
    expect(second.username).toMatch(madeUpForSam);
  });

  it('lets both in when two ask for the same username at the same moment, one of them with it', async () => {
    // The two requests may or may not truly overlap inside the database: either way both must get
    // in and exactly one must have the name. (The overlap itself, where the second finds the name
    // free and loses it on the insert, was checked by hand with two sessions: see the pull request.)
    const wanted = unused('race');
    const both = await Promise.all([
      join({ display_name: 'Sam Rivera', username: wanted }),
      join({ display_name: 'Sam Rivera', username: wanted }),
    ]);
    expect(both.filter((p) => p.username === wanted)).toHaveLength(1);
    expect(both.find((p) => p.username !== wanted)?.username).toMatch(madeUpForSam);
  });

  it('does not fail a sign-up over a username that cannot be had', async () => {
    // Kept for Carza, malformed, or not even text: whatever arrives with the sign-up is only a request.
    const cannot = [
      'admin',
      'carza',
      'carza_support',
      'ab',
      'has space',
      'semi;colon',
      'x'.repeat(31),
      '',
      42,
      null,
      { a: 1 },
    ];
    for (const asked of cannot) {
      const got = await join({ display_name: 'Sam Rivera', username: asked });
      expect(got.username, JSON.stringify(asked)).toMatch(madeUpForSam);
    }
  });

  it('makes one up, as before, when none is asked for', async () => {
    // Joining with Google: a name from Google, and no username.
    expect((await join({ full_name: 'Ana Lima' })).username).toMatch(/^analima_[0-9a-f]{6}$/);
    expect(await join({})).toEqual({
      username: expect.stringMatching(/^carzamember_[0-9a-f]{6}$/),
      display_name: 'Carza member',
    });
  });
});

describe('asking whether a username is free', () => {
  const ask = async (as: ReturnType<typeof anon>, name: string) => {
    const { data, error } = await as.rpc('username_available', { p_username: name });
    if (error) throw error;
    return data;
  };

  it('says yes to a free one and no once someone has it, signed in or not', async () => {
    const wanted = unused('free');
    const member = await createUser('asker');
    expect(await ask(anon(), wanted)).toBe(true);
    expect(await ask(member.client, wanted)).toBe(true);

    await join({ display_name: 'Sam Rivera', username: wanted });
    expect(await ask(anon(), wanted)).toBe(false);
    expect(await ask(member.client, wanted)).toBe(false);
  });

  it('says no to names Carza keeps for itself and to malformed ones', async () => {
    const no = ['admin', 'support', 'carza', 'carza_support', 'ab', 'Has_Capital', 'has space'];
    for (const name of [...no, 'x'.repeat(31), ''])
      expect(await ask(anon(), name), name).toBe(false);
  });
});
