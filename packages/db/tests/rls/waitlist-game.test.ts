import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

// The waitlist's Coastal Drive board: table waitlist_game_scores, closed to the API, behind
// waitlist_game_start / _submit / _name / _board (secret key only: its players are play passes, not
// accounts) and waitlist_game_remove (a signed-in Carza admin).
//
// The board is one list for the whole database, and other runs may have left rows. So the players made
// here hold speeds no run reaches (1,900 MPH and up), written straight into the table with the secret
// key, and every row this file makes is deleted at the end.

/** The highest speed the board takes, in MPH. */
const CEILING = 2_000;
const passes: string[] = [];
const pass = () => {
  const id = randomUUID();
  passes.push(id);
  return id;
};
const sender = () => randomBytes(32).toString('hex');
const tag = randomUUID().slice(0, 8);
/** A name nobody else has: every name in this file ends with the same random tag. */
const named = (who: string) => `${who}_${tag}`;

const start = (p: string, s = sender()) =>
  admin.rpc('waitlist_game_start', { p_pass: p, p_sender_hash: s });
const hand = (p: string, speed: number | null) =>
  admin.rpc('waitlist_game_submit', { p_pass: p, p_score: speed as number });
const name = (p: string, n: string) => admin.rpc('waitlist_game_name', { p_pass: p, p_name: n });
const board = async (p?: string) => {
  const { data, error } = await admin.rpc('waitlist_game_board', p ? { p_pass: p } : {});
  if (error) throw error;
  return data;
};
const rowOf = async (p: string) => {
  const { data, error } = await admin
    .from('waitlist_game_scores')
    .select('*')
    .eq('pass_id', p)
    .maybeSingle();
  if (error) throw error;
  return data;
};
/** Makes the run in progress `seconds` older, as if that much time had passed. */
async function backdateRun(p: string, seconds: number) {
  const started = (await rowOf(p))?.run_started_at;
  if (!started) throw new Error('backdateRun: no run in progress');
  const { error } = await admin
    .from('waitlist_game_scores')
    .update({ run_started_at: new Date(Date.parse(started) - seconds * 1000).toISOString() })
    .eq('pass_id', p);
  if (error) throw error;
}
/** A player written straight into the table: already named (or not) and holding this best. */
async function player(who: string | null, speed: number, bestAt = new Date()) {
  const p = pass();
  const { error } = await admin.from('waitlist_game_scores').insert({
    pass_id: p,
    name: who && named(who),
    best_score: speed,
    best_at: bestAt.toISOString(),
    sender_hash: sender(),
  });
  if (error) throw error;
  return p;
}

let member: TestUser;
let boss: TestUser;

beforeAll(async () => {
  [member, boss] = await Promise.all([createUser('wg-member'), createUser('wg-admin')]);
  const { error } = await admin.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
  if (error) throw error;
});
afterAll(async () => {
  await admin.from('waitlist_game_scores').delete().in('pass_id', passes);
  await cleanup();
});

describe('waitlist game board, who can reach it', () => {
  it('only the secret key can start a run, hand in a speed, choose a name or read the board', async () => {
    const p = pass();
    for (const client of [anon(), member.client, boss.client]) {
      const calls = await Promise.all([
        client.rpc('waitlist_game_start', { p_pass: p, p_sender_hash: sender() }),
        client.rpc('waitlist_game_submit', { p_pass: p, p_score: 60 }),
        client.rpc('waitlist_game_name', { p_pass: p, p_name: named('sneak') }),
        client.rpc('waitlist_game_board', { p_pass: p }),
      ]);
      expect(calls.map((c) => c.error?.code)).toEqual(['42501', '42501', '42501', '42501']);
    }
    expect(await rowOf(p)).toBeNull();
  });

  it('the table is closed to visitors and members: nothing read, nothing written', async () => {
    const p = await player('closed', 1_900);
    for (const client of [anon(), member.client]) {
      // Refused outright (a visitor) or nothing to see (a member): either way, no rows.
      const read = await client.from('waitlist_game_scores').select('name, best_score');
      expect(read.data ?? []).toEqual([]);
      const insert = await client
        .from('waitlist_game_scores')
        .insert({ pass_id: randomUUID(), sender_hash: sender(), best_score: 1_999 });
      expect(insert.error).not.toBeNull();
      const update = await client
        .from('waitlist_game_scores')
        .update({ best_score: 1_999 })
        .eq('pass_id', p)
        .select('name');
      expect(update.data ?? []).toEqual([]);
      const gone = await client
        .from('waitlist_game_scores')
        .delete()
        .eq('pass_id', p)
        .select('name');
      expect(gone.data ?? []).toEqual([]);
    }
    expect((await rowOf(p))?.best_score).toBe(1_900);
  });

  it('a Carza admin reads names, speeds and who was removed, never the pass id, the sender hash or a time, and changes nothing directly', async () => {
    const p = await player('seen', 1_900);
    const facts = await boss.client
      .from('waitlist_game_scores')
      .select('name, best_score, removed_at')
      .eq('name', named('seen'));
    expect(facts.error).toBeNull();
    expect(facts.data).toEqual([{ name: named('seen'), best_score: 1_900, removed_at: null }]);
    for (const column of ['pass_id', 'sender_hash', 'removed_by', 'created_at', 'best_at', '*']) {
      const hidden = await boss.client.from('waitlist_game_scores').select(column);
      expect(hidden.error?.code).toBe('42501');
    }
    const update = await boss.client
      .from('waitlist_game_scores')
      .update({ best_score: 1 })
      .eq('name', named('seen'));
    expect(update.error?.code).toBe('42501');
    expect((await rowOf(p))?.best_score).toBe(1_900);
  });
});

describe('waitlist game board, a run from start to speed', () => {
  it('a speed with no run started is answered no_run, and no row is created', async () => {
    const p = pass();
    expect((await hand(p, 100)).data).toEqual([{ status: 'no_run', best: 0 }]);
    expect(await rowOf(p)).toBeNull();
  });

  it('starting a run creates the player: a run in progress, no name, a best of 0', async () => {
    const p = pass();
    const s = sender();
    expect((await start(p, s)).error).toBeNull();
    expect(await rowOf(p)).toMatchObject({
      name: null,
      best_score: 0,
      best_at: null,
      removed_at: null,
      sender_hash: s,
    });
    expect((await rowOf(p))?.run_started_at).not.toBeNull();
  });

  it('a second start within a second changes nothing; a later one moves the start to now', async () => {
    const p = pass();
    await start(p);
    const first = (await rowOf(p))!.run_started_at!;
    await start(p);
    expect((await rowOf(p))!.run_started_at).toBe(first);

    // 100 seconds would allow about 459 MPH. Starting again throws that away.
    await backdateRun(p, 100);
    expect((await start(p)).error).toBeNull();
    const moved = (await rowOf(p))!.run_started_at!;
    expect(Date.parse(moved)).toBeGreaterThan(Date.parse(first));
    expect((await hand(p, 400)).data).toEqual([{ status: 'refused', best: 0 }]);
  });

  it('a speed out of range (none, negative, over 2,000 MPH) is an error, and the run is not used up', async () => {
    const p = pass();
    await start(p);
    for (const speed of [null, -1, CEILING + 1]) {
      const { data, error } = await hand(p, speed);
      expect(error?.code).toBe('22023');
      expect(data).toBeNull();
    }
    expect((await hand(p, 120)).data).toEqual([{ status: 'best', best: 120 }]);
  });

  it('a first speed is a new best, a run counts once, and a slower or equal run leaves the best standing', async () => {
    const p = pass();
    await start(p);
    expect((await hand(p, 120)).data).toEqual([{ status: 'best', best: 120 }]);
    expect(await rowOf(p)).toMatchObject({ best_score: 120, run_started_at: null });
    expect((await hand(p, 125)).data).toEqual([{ status: 'no_run', best: 120 }]);

    const saved = await rowOf(p);
    for (const speed of [80, 120]) {
      await start(p);
      expect((await hand(p, speed)).data).toEqual([{ status: 'kept', best: 120 }]);
      expect(await rowOf(p)).toEqual(saved);
    }
  });

  it('300 MPH a moment after the start is refused: nothing is saved, and the run is used up', async () => {
    const p = pass();
    await start(p);
    expect((await hand(p, 300)).data).toEqual([{ status: 'refused', best: 0 }]);
    expect(await rowOf(p)).toMatchObject({ best_score: 0, best_at: null, run_started_at: null });
    expect((await hand(p, 100)).data).toEqual([{ status: 'no_run', best: 0 }]);
  });

  it('the speed allowed follows the time driven: ten seconds allow 170 MPH but not 200, a minute 340 but not 380', async () => {
    for (const [seconds, tooFast, fine] of [
      [10, 200, 170],
      [60, 380, 340],
    ] as const) {
      const p = pass();
      await start(p);
      await backdateRun(p, seconds);
      expect((await hand(p, tooFast)).data).toEqual([{ status: 'refused', best: 0 }]);
      await start(p);
      await backdateRun(p, seconds);
      expect((await hand(p, fine)).data).toEqual([{ status: 'best', best: fine }]);
    }
  });

  it('two speeds sent at the same moment for one run: one is counted, the other finds the run used', async () => {
    const p = pass();
    await start(p);
    const answers = await Promise.all([hand(p, 100), hand(p, 100)]);
    expect(answers.map((a) => a.error)).toEqual([null, null]);
    expect(answers.map((a) => a.data?.[0]?.status).sort()).toEqual(['best', 'no_run']);
  });

  it('one sender can add 20 new players an hour (CZ429 after that); players already there still start', async () => {
    const s = sender();
    const first = pass();
    expect((await start(first, s)).error).toBeNull();
    for (let i = 1; i < 20; i++) expect((await start(pass(), s)).error).toBeNull();
    const extra = pass();
    expect((await start(extra, s)).error?.code).toBe('CZ429');
    expect(await rowOf(extra)).toBeNull();
    // Someone else, and the sender's own earlier players, are not held up.
    expect((await start(pass())).error).toBeNull();
    expect((await start(first, s)).error).toBeNull();
  });
});

describe('waitlist game board, choosing a name', () => {
  it('a name is 3 to 20 lowercase letters, digits or underscores', async () => {
    const p = pass();
    await start(p);
    for (const bad of ['ab', 'Has_Caps', 'has space', 'x'.repeat(21), 'né', '']) {
      expect((await name(p, bad)).data).toBe('invalid');
    }
    expect((await rowOf(p))?.name).toBeNull();
  });

  it('is chosen once: saved the first time, and never changed after', async () => {
    const p = pass();
    await start(p);
    expect((await name(p, named('once'))).data).toBe('saved');
    expect((await name(p, named('twice'))).data).toBe('named');
    expect((await rowOf(p))?.name).toBe(named('once'));
  });

  it('cannot be another player’s name, one of Carza’s own, or a member’s username', async () => {
    const [first, second] = [pass(), pass()];
    await Promise.all([start(first), start(second)]);
    expect((await name(first, named('mine'))).data).toBe('saved');
    expect((await name(second, named('mine'))).data).toBe('taken');
    expect((await name(second, 'carza')).data).toBe('taken');
    expect((await name(second, 'carza_support')).data).toBe('taken');
    const { data } = await admin.from('profiles').select('username').eq('id', member.id).single();
    expect((await name(second, data!.username)).data).toBe('taken');
    expect((await rowOf(second))?.name).toBeNull();
  });

  it('two players asking for the same name at once: one gets it', async () => {
    const [first, second] = [pass(), pass()];
    await Promise.all([start(first), start(second)]);
    const answers = await Promise.all([name(first, named('race')), name(second, named('race'))]);
    expect(answers.map((a) => a.data).sort()).toEqual(['saved', 'taken']);
  });

  it('needs a play pass that has started a run', async () => {
    expect((await name(pass(), named('nobody'))).data).toBe('no_run');
  });
});

describe('waitlist game board, the ten fastest', () => {
  /** Twelve named players, fastest first. Third and fourth tie: the earlier best goes first. */
  const SPEEDS = [
    1_990, 1_980, 1_970, 1_970, 1_960, 1_950, 1_940, 1_930, 1_920, 1_910, 1_905, 1_901,
  ];
  let twelve: string[];
  const top = (you?: string) =>
    SPEEDS.slice(0, 10).map((score, i) => ({
      place: i + 1,
      username: named(`p${i + 1}`),
      score,
      you: twelve[i] === you,
    }));

  beforeAll(async () => {
    const anHourAgo = Date.now() - 3_600_000;
    // Written slowest first, so the order they sit in the table is never the order of the board. The
    // third's best is older than the fourth's.
    twelve = [];
    for (let i = SPEEDS.length - 1; i >= 0; i--) {
      const at = new Date(i === 2 ? anHourAgo - 60_000 : anHourAgo);
      twelve[i] = await player(`p${i + 1}`, SPEEDS[i]!, at);
    }
  });

  it('lists exactly ten players, fastest first, the earlier of two equal speeds first, with only place, name, speed and you', async () => {
    const rows = await board();
    expect(rows).toEqual(top());
    expect(Object.keys(rows[0]!).sort()).toEqual(['place', 'score', 'username', 'you']);
  });

  it('marks a player inside the ten on their own row, and adds no row for them', async () => {
    expect(await board(twelve[3])).toEqual(top(twelve[3]));
  });

  it('adds the row of a named player outside the ten last, with no place', async () => {
    expect(await board(twelve[11])).toEqual([
      ...top(),
      { place: null, username: named('p12'), score: 1_901, you: true },
    ]);
  });

  it('a player with a speed and no name is not on the board: they get their own row, with no place and no name', async () => {
    const unnamed = await player(null, CEILING);
    expect(await board()).toEqual(top());
    expect(await board(unnamed)).toEqual([
      ...top(),
      { place: null, username: null, score: CEILING, you: true },
    ]);
    // Once they choose a name, they are on it.
    expect((await name(unnamed, named('late'))).data).toBe('saved');
    expect((await board(unnamed))[0]).toEqual({
      place: 1,
      username: named('late'),
      score: CEILING,
      you: true,
    });
    await admin.from('waitlist_game_scores').delete().eq('pass_id', unnamed);
  });

  it('adds no row for a play pass with a run but no speed, or one that never played', async () => {
    const started = pass();
    await start(started);
    expect(await board(started)).toEqual(top());
    expect(await board(randomUUID())).toEqual(top());
  });
});

describe('waitlist game board, taking a player off', () => {
  const remove = (by: TestUser, who: string) =>
    by.client.rpc('waitlist_game_remove', { p_name: who });

  it('only a signed-in Carza admin can: a visitor and a member are refused, and nothing changes', async () => {
    const p = await player('stays', 1_900);
    expect((await anon().rpc('waitlist_game_remove', { p_name: named('stays') })).error?.code).toBe(
      '42501',
    );
    expect((await remove(member, named('stays'))).error?.code).toBe('42501');
    expect((await rowOf(p))?.removed_at).toBeNull();
  });

  it('an admin naming nobody gets P0002', async () => {
    expect((await remove(boss, named('nobody'))).error?.code).toBe('P0002');
  });

  it('an admin takes a player off for everyone, and they stay off: no start, no speed, no new name', async () => {
    const p = await player('gone', CEILING);
    await start(p);
    expect((await board())[0]).toMatchObject({ username: named('gone') });

    expect((await remove(boss, named('gone'))).error).toBeNull();
    expect(await rowOf(p)).toMatchObject({
      best_score: CEILING,
      run_started_at: null,
      removed_by: boss.id,
    });
    expect((await board()).map((row) => row.username)).not.toContain(named('gone'));
    expect((await board(p)).filter((row) => row.you)).toEqual([]);

    expect((await start(p)).error).toBeNull();
    expect((await rowOf(p))?.run_started_at).toBeNull();
    expect((await hand(p, 100)).data).toEqual([{ status: 'removed', best: 0 }]);
    expect((await name(p, named('back'))).data).toBe('removed');
    // The name is not freed for someone else either.
    const other = pass();
    await start(other);
    expect((await name(other, named('gone'))).data).toBe('taken');
    // Removing them again changes nothing.
    const before = await rowOf(p);
    expect((await remove(boss, named('gone'))).error).toBeNull();
    expect(await rowOf(p)).toEqual(before);
  });
});
