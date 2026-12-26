import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import type { TypedClient } from '../../src';
import { admin, anon, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// The Coastal Drive board: table game_scores, closed to the API, behind start_game_run,
// submit_game_score, game_leaderboard and remove_game_score.
//
// The board is one list for the whole database, ranked by top speed in whole MPH. The local seed has
// three sample scores (212 at most), and other runs may have left rows of their own. So every check here is about this file's
// members, whose scores sit far above the seed and are written straight into the table with the
// secret key (arranging only). "Exactly ten rows" needs more than that: the twelve `players` hold the
// twelve highest scores in the table for as long as the file runs, and a test that puts someone above
// them takes that row away when it ends.

type Member = TestUser & { username: string };
type Player = Member & { score: number };
type Board = Awaited<ReturnType<typeof board>>;

/** The highest score (a top speed in MPH) the board takes. */
const CEILING = 2_000;
/** The twelve players' bests, in board order. Third and fourth tie, and so do fifth and sixth. */
const PLAYER_SCORES = [
  1_990, 1_980, 1_970, 1_970, 1_960, 1_960, 1_950, 1_940, 1_930, 1_920, 1_910, 1_905,
];
/** Under all twelve players (so never among the ten), far above the seed. */
const BELOW = 1_900;
/** Every column a signed-in member may read: all but removed_by. */
const COLUMNS = 'user_id, best_score, best_at, run_started_at, removed_at, created_at';

let boss: TestUser;
let players: Player[];

/** A new member who has never played or, with `score`, one who already holds that best. */
async function member(label: string, score?: number): Promise<Member> {
  const user = await createUser(label);
  const { data, error } = await admin
    .from('profiles')
    .select('username')
    .eq('id', user.id)
    .single();
  if (error) throw error;
  if (score !== undefined) {
    const { error: rowError } = await admin
      .from('game_scores')
      .insert({ user_id: user.id, best_score: score, best_at: new Date().toISOString() });
    if (rowError) throw rowError;
  }
  return { ...user, username: data.username };
}

/** A member with the highest score in the table, for the length of one test. */
async function topMember(label: string) {
  const top = await member(label, CEILING);
  onTestFinished(async () => {
    await admin.from('game_scores').delete().eq('user_id', top.id);
  });
  return top;
}

/** The player at this place among the twelve: 1 is the best, 11 and 12 are outside the ten. */
const placed = (place: number) => players[place - 1]!;

const start = (who: TestUser) => who.client.rpc('start_game_run');
// The generated type says a number; nothing stops a caller sending null.
const hand = (who: TestUser, score: number | null) =>
  who.client.rpc('submit_game_score', { p_score: score as number });
const remove = (by: TestUser, who: { username: string }) =>
  by.client.rpc('remove_game_score', { p_username: who.username });

/** The member's row as it is in the table (secret key): what was saved, never what is allowed. */
async function rowOf(who: { id: string }) {
  const { data, error } = await admin
    .from('game_scores')
    .select('*')
    .eq('user_id', who.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Makes the member's run in progress `seconds` older, as if that much time had passed, and returns the
 * start it now has. Counted from the start the database noted, so the test's own clock plays no part.
 */
async function backdateRun(who: TestUser, seconds: number) {
  const started = (await rowOf(who))?.run_started_at;
  if (!started) throw new Error('backdateRun: no run in progress');
  const { data, error } = await admin
    .from('game_scores')
    .update({ run_started_at: new Date(Date.parse(started) - seconds * 1000).toISOString() })
    .eq('user_id', who.id)
    .select('run_started_at')
    .single();
  if (error) throw error;
  return data.run_started_at!;
}

/** The board as this caller gets it. */
async function board(client: TypedClient) {
  const { data, error } = await client.rpc('game_leaderboard');
  if (error) throw error;
  return data;
}

/** The username the sign-up trigger gave this account. */
async function usernameOf(who: { id: string }) {
  const { data, error } = await admin.from('profiles').select('username').eq('id', who.id).single();
  if (error) throw error;
  return data;
}

/** The board's rows about this member. */
const on = (rows: Board, who: { username: string }) =>
  rows.filter((row) => row.username === who.username);

/** How the board lists these players, in this order: places from 1, `you` on the caller's own row. */
const listed = (shown: Player[], you?: TestUser) =>
  shown.map((p, i) => ({
    place: i + 1,
    username: p.username,
    score: p.score,
    you: p.id === you?.id,
  }));
const topTen = (you?: TestUser) => listed(players.slice(0, 10), you);

beforeAll(async () => {
  // A row left above the players (by an interrupted run, say) would be in the ten instead of them.
  const { data: rivals } = await admin
    .from('game_scores')
    .select('user_id')
    .gte('best_score', Math.min(...PLAYER_SCORES))
    .is('removed_at', null);
  if (rivals?.length !== 0) {
    throw new Error(
      `game_scores already holds ${rivals?.length ?? 'unreadable'} score(s) as high as this file's own. ` +
        'Delete those rows from the local database (or `supabase db reset`), then run again.',
    );
  }

  const [made, carza] = await Promise.all([
    Promise.all(PLAYER_SCORES.map((_, i) => member(`lb-p${i + 1}`))),
    createCarzaAdmin('lb-admin'),
  ]);
  boss = carza;

  const byId = (a: Member, b: Member) => (a.id < b.id ? -1 : 1);
  // Third and fourth tie on score, and the earlier best has to win. It goes to the one whose id sorts
  // last: were the time ignored, the ids would put them the other way round.
  const [laterBest, earlierBest] = made.slice(2, 4).sort(byId);
  // Fifth and sixth tie on score and on time, which leaves the id: the lower one first.
  const [lowerId, higherId] = made.slice(4, 6).sort(byId);
  players = [
    ...made.slice(0, 2),
    earlierBest!,
    laterBest!,
    lowerId!,
    higherId!,
    ...made.slice(6),
  ].map((m, i) => ({ ...m, score: PLAYER_SCORES[i]! }));

  // One time for everybody (so the fifth and sixth really are level), and an earlier one for the third.
  const anHourAgo = Date.now() - 3_600_000;
  const [earlier, later] = [anHourAgo - 3_600_000, anHourAgo].map((t) => new Date(t).toISOString());
  const rows = players.map((p, i) => ({
    user_id: p.id,
    best_score: p.score,
    best_at: i === 2 ? earlier : later,
  }));
  // Written worst first, so the order they sit in the table is never the order of the board.
  const { error } = await admin.from('game_scores').insert(rows.reverse());
  if (error) throw error;
});
afterAll(cleanup);

describe('game board, signed out', () => {
  it('nobody can start a run, hand in a score or take a member off the board', async () => {
    const target = await member('lb-target', BELOW);
    const before = await rowOf(target);
    const visitor = anon();

    expect((await visitor.rpc('start_game_run')).error?.code).toBe('42501');
    expect((await visitor.rpc('submit_game_score', { p_score: 100 })).error?.code).toBe('42501');
    expect(
      (await visitor.rpc('remove_game_score', { p_username: target.username })).error?.code,
    ).toBe('42501');
    expect(await rowOf(target)).toEqual(before);
  });

  it('the score table is closed: nothing can be read, and nothing written', async () => {
    const target = await member('lb-target', BELOW);
    const before = await rowOf(target);
    const table = () => anon().from('game_scores');

    expect((await table().select('user_id')).error?.code).toBe('42501');
    expect((await table().select(COLUMNS).eq('user_id', target.id)).error?.code).toBe('42501');
    expect((await table().insert({ user_id: target.id, best_score: 1 })).error?.code).toBe('42501');
    expect((await table().update({ best_score: 1 }).eq('user_id', target.id)).error?.code).toBe(
      '42501',
    );
    expect((await table().delete().eq('user_id', target.id)).error?.code).toBe('42501');
    expect(await rowOf(target)).toEqual(before);
  });

  it('the board can be read, and carries only place, username, score and you', async () => {
    const { data, error } = await anon().rpc('game_leaderboard');
    expect(error).toBeNull();
    expect(on(data!, placed(1))).toEqual([
      { place: 1, username: placed(1).username, score: placed(1).score, you: false },
    ]);
    for (const row of data!)
      expect(Object.keys(row).sort()).toEqual(['place', 'score', 'username', 'you']);
    // Nobody is "you" to a visitor.
    expect(data!.filter((row) => row.you)).toEqual([]);
  });
});

describe('game board, a run from start to score', () => {
  it('a score with no run started is answered no_run, and no row is created', async () => {
    const m = await member('lb-run');
    expect((await hand(m, 100)).data).toEqual([{ status: 'no_run', best: 0 }]);
    expect(await rowOf(m)).toBeNull();
  });

  it("starting a run creates the member's row: a run in progress, and a best of 0", async () => {
    const m = await member('lb-run');
    expect((await start(m)).error).toBeNull();
    const row = await rowOf(m);
    expect(row).toMatchObject({
      user_id: m.id,
      best_score: 0,
      best_at: null,
      removed_at: null,
      removed_by: null,
    });
    expect(row!.run_started_at).not.toBeNull();
  });

  it('a speed out of range (none, negative, over 2,000 MPH) is an error, and the run is not used up', async () => {
    const m = await member('lb-run');
    await start(m);
    const started = (await rowOf(m))!.run_started_at;

    for (const score of [null, -1, CEILING + 1]) {
      const { data, error } = await hand(m, score);
      expect(error?.code).toBe('22023');
      expect(data).toBeNull();
    }
    expect((await rowOf(m))!.run_started_at).toBe(started);
    // The run is still there to count a real score.
    expect((await hand(m, 120)).data).toEqual([{ status: 'best', best: 120 }]);
  });

  it('the ends of the range, 0 and 2,000, are speeds like any other, not errors', async () => {
    const m = await member('lb-run');
    await start(m);
    expect((await hand(m, 0)).data).toEqual([{ status: 'kept', best: 0 }]);
    await start(m);
    expect((await hand(m, CEILING)).data).toEqual([{ status: 'refused', best: 0 }]);
  });

  it('a small score straight after the start is a new best: saved, and the run is used up', async () => {
    const m = await member('lb-run');
    await start(m);
    expect((await hand(m, 120)).data).toEqual([{ status: 'best', best: 120 }]);
    const row = await rowOf(m);
    expect(row).toMatchObject({ best_score: 120, run_started_at: null });
    expect(row!.best_at).not.toBeNull();
  });

  it('a run counts once: a score handed in for it again is answered no_run', async () => {
    const m = await member('lb-run');
    await start(m);
    expect((await hand(m, 120)).data).toEqual([{ status: 'best', best: 120 }]);
    const saved = await rowOf(m);

    expect((await hand(m, 120)).data).toEqual([{ status: 'no_run', best: 120 }]);
    expect((await hand(m, 200)).data).toEqual([{ status: 'no_run', best: 120 }]);
    expect(await rowOf(m)).toEqual(saved);
  });

  it('a new run with a lower score, or the same one, leaves the best standing (kept)', async () => {
    const m = await member('lb-run', 120);
    const saved = await rowOf(m);

    for (const score of [80, 120]) {
      await start(m);
      expect((await hand(m, score)).data).toEqual([{ status: 'kept', best: 120 }]);
      // Neither the best nor the time it was set (which settles a tie) has moved, and the run is used up.
      expect(await rowOf(m)).toEqual(saved);
    }
  });

  it('300 MPH a moment after the start is refused: nothing is saved, and the run is used up', async () => {
    const m = await member('lb-run');
    await start(m);
    expect((await hand(m, 300)).data).toEqual([{ status: 'refused', best: 0 }]);
    expect(await rowOf(m)).toMatchObject({ best_score: 0, best_at: null, run_started_at: null });
    expect((await hand(m, 100)).data).toEqual([{ status: 'no_run', best: 0 }]);
  });

  it('ten seconds into a run, 200 MPH is refused and 170 is accepted', async () => {
    const m = await member('lb-run');
    // The car's own rule, with ten seconds' grace and 2 MPH for rounding: 178 MPH ten seconds in.
    await start(m);
    await backdateRun(m, 10);
    expect((await hand(m, 200)).data).toEqual([{ status: 'refused', best: 0 }]);
    expect(await rowOf(m)).toMatchObject({ best_score: 0, best_at: null, run_started_at: null });

    await start(m);
    await backdateRun(m, 10);
    expect((await hand(m, 170)).data).toEqual([{ status: 'best', best: 170 }]);
    expect(await rowOf(m)).toMatchObject({ best_score: 170, run_started_at: null });
  });

  it('the speed allowed follows the time driven: a minute allows 340 MPH but not 380', async () => {
    const m = await member('lb-run');
    // A minute in, the car itself is at 325 MPH; with the grace, about 356 is the most that is taken.
    await start(m);
    await backdateRun(m, 60);
    expect((await hand(m, 380)).data).toEqual([{ status: 'refused', best: 0 }]);
    await start(m);
    await backdateRun(m, 60);
    expect((await hand(m, 340)).data).toEqual([{ status: 'best', best: 340 }]);
  });

  it('two speeds sent at the same moment for one run: one is counted, the other finds the run used', async () => {
    const m = await member('lb-twice');
    expect((await start(m)).error).toBeNull();
    const answers = await Promise.all([hand(m, 100), hand(m, 100)]);
    expect(answers.map((a) => a.error)).toEqual([null, null]);
    expect(answers.map((a) => a.data?.[0]?.status).sort()).toEqual(['best', 'no_run']);
    expect((await rowOf(m))?.best_score).toBe(100);
  });

  it("starting runs is limited to 30 a minute (CZ429), and the limit is each member's own", async () => {
    const [busy, calm] = await Promise.all([member('lb-busy'), member('lb-calm')]);
    // The limit counts in whole minutes, so a minute turning over mid-way can let a few more through:
    // by the 61st start it has been reached either way, and never before the 31st.
    let allowed = 0;
    let refusal: string | undefined;
    while (allowed < 61 && !refusal) {
      const { error } = await start(busy);
      if (error) refusal = error.code;
      else allowed++;
    }
    expect(refusal).toBe('CZ429');
    expect(allowed).toBeGreaterThanOrEqual(30);
    expect((await start(calm)).error).toBeNull();
  });

  it('starting again moves the start to now, so an old start cannot be kept to earn more', async () => {
    const m = await member('lb-run');
    await start(m);
    // 100 seconds would allow about 459 MPH.
    const old = await backdateRun(m, 100);

    expect((await start(m)).error).toBeNull();
    const moved = (await rowOf(m))!.run_started_at!;
    expect(Date.parse(moved) - Date.parse(old)).toBeGreaterThanOrEqual(100_000);
    expect((await hand(m, 400)).data).toEqual([{ status: 'refused', best: 0 }]);
  });
});

describe('game board, the ten best', () => {
  it('lists exactly ten members, best first, in places 1 to 10, and cuts the eleventh and twelfth', async () => {
    const rows = await board(anon());
    expect(rows).toEqual(topTen());
    expect(rows.map((row) => row.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect([...on(rows, placed(11)), ...on(rows, placed(12))]).toEqual([]);
  });

  it('puts the earlier of two equal scores first, and the lower id when the times are equal too', async () => {
    const rows = await board(anon());
    // Third and fourth: the same score, and the third's id sorts after the fourth's.
    expect(rows.slice(2, 4).map((row) => row.score)).toEqual([1_970, 1_970]);
    expect(rows.slice(2, 4).map((row) => row.username)).toEqual([
      placed(3).username,
      placed(4).username,
    ]);
    // Fifth and sixth: the same score at the same time.
    expect(rows.slice(4, 6).map((row) => row.score)).toEqual([1_960, 1_960]);
    expect(rows.slice(4, 6).map((row) => row.username)).toEqual([
      placed(5).username,
      placed(6).username,
    ]);
  });

  it('marks a member inside the ten on their own row, and adds no row for them', async () => {
    const fourth = placed(4);
    const rows = await board(fourth.client);
    expect(rows).toEqual(topTen(fourth));
    expect(rows.filter((row) => row.you)).toEqual([
      { place: 4, username: fourth.username, score: fourth.score, you: true },
    ]);
  });

  it('adds the row of a member outside the ten last, with no place', async () => {
    const twelfth = placed(12);
    expect(await board(twelfth.client)).toEqual([
      ...topTen(),
      { place: null, username: twelfth.username, score: twelfth.score, you: true },
    ]);
  });

  it('adds no row for a member with a run but no score, or for one who never played', async () => {
    const [starter, idle] = await Promise.all([member('lb-starter'), member('lb-idle')]);
    expect((await start(starter)).error).toBeNull();
    expect(await board(starter.client)).toEqual(topTen());
    expect(await board(idle.client)).toEqual(topTen());
  });

  it("never ranks Carza's own accounts: an admin and the official account holding the highest scores are on nobody's board", async () => {
    const [staff, official] = await Promise.all([topMember('lb-staff'), topMember('lb-official')]);
    const marked = await Promise.all([
      admin.from('profiles').update({ role: 'admin' }).eq('id', staff.id),
      admin.from('profiles').update({ official: true }).eq('id', official.id),
    ]);
    expect(marked.map((m) => m.error)).toEqual([null, null]);

    // Members and visitors see the same ten as before, with nobody moved down a place.
    expect(await board(anon())).toEqual(topTen());
    expect(await board(placed(1).client)).toEqual(topTen(placed(1)));
    // Each of the two still gets their own best, as a row of their own with no place.
    for (const own of [staff, official]) {
      expect(await board(own.client)).toEqual([
        ...topTen(),
        { place: null, username: own.username, score: CEILING, you: true },
      ]);
    }
  });

  it("saves a Carza account's scores like anyone's: only the ranking leaves them out", async () => {
    const staff = await createCarzaAdmin('lb-staff-run');
    expect((await start(staff)).error).toBeNull();
    expect((await hand(staff, 120)).data).toEqual([{ status: 'best', best: 120 }]);
    expect((await rowOf(staff))?.best_score).toBe(120);
    expect(on(await board(anon()), await usernameOf(staff))).toEqual([]);
  });

  it('shows a renamed member under the new username', async () => {
    const m = await topMember('lb-renamer');
    const renamed = `lb_renamed_${randomUUID().slice(0, 8)}`;
    expect(on(await board(anon()), m)).toMatchObject([{ score: CEILING }]);

    expect(
      (await m.client.from('profiles').update({ username: renamed }).eq('id', m.id)).error,
    ).toBeNull();

    for (const [client, you] of [
      [anon(), false],
      [m.client, true],
    ] as const) {
      const rows = await board(client);
      expect(on(rows, { username: renamed })).toMatchObject([{ score: CEILING, you }]);
      expect(on(rows, m)).toEqual([]);
    }
  });

  describe('when members have blocked each other, or an admin', () => {
    // The fifth blocks the eighth, and the second blocks the admin, for these tests only.
    const pairs = () => [
      [placed(5), placed(8)],
      [placed(2), boss],
    ];
    beforeAll(async () => {
      for (const [blocker, blocked] of pairs()) {
        const { error } = await blocker!.client.from('blocks').insert({ blocked_id: blocked!.id });
        if (error) throw error;
      }
    });
    afterAll(async () => {
      for (const [blocker, blocked] of pairs()) {
        await admin
          .from('blocks')
          .delete()
          .eq('blocker_id', blocker!.id)
          .eq('blocked_id', blocked!.id);
      }
    });

    it('the board is one board: a block changes nothing on it, for either side or anyone else', async () => {
      const [blocker, blocked] = [placed(5), placed(8)];
      expect(await board(blocker.client)).toEqual(topTen(blocker));
      expect(await board(blocked.client)).toEqual(topTen(blocked));
      expect(await board(placed(1).client)).toEqual(topTen(placed(1)));
      expect(await board(anon())).toEqual(topTen());
    });

    it('a member cannot hide from Carza by blocking an admin: the admin still sees them in their place', async () => {
      const rows = await board(boss.client);
      expect(rows).toEqual(topTen());
      expect(on(rows, placed(2))).toMatchObject([{ place: 2 }]);
    });
  });
});

describe('game board, the score table through the API', () => {
  it('a member reads exactly one row, their own', async () => {
    const twelfth = placed(12);
    const { data, error } = await twelfth.client.from('game_scores').select(COLUMNS);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ user_id: twelfth.id, best_score: twelfth.score });

    // Asking for someone else's by id finds nothing.
    const other = await twelfth.client
      .from('game_scores')
      .select(COLUMNS)
      .eq('user_id', placed(1).id);
    expect(other.data).toEqual([]);
  });

  it('nobody reads removed_by: naming it, select * and filtering on it are all refused', async () => {
    for (const client of [placed(12).client, boss.client]) {
      const table = () => client.from('game_scores');
      expect((await table().select('removed_by')).error?.code).toBe('42501');
      expect((await table().select('*')).error?.code).toBe('42501');
      expect((await table().select('user_id').not('removed_by', 'is', null)).error?.code).toBe(
        '42501',
      );
    }
  });

  it('a member cannot insert, update or delete a row, their own included', async () => {
    const [m, other, rowless] = await Promise.all([
      member('lb-writer', BELOW),
      member('lb-other', BELOW),
      member('lb-rowless'),
    ]);
    // A run in progress: making it look older is the change that would pay.
    await start(m);
    const before = [await rowOf(m), await rowOf(other)];
    const table = () => m.client.from('game_scores');
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

    for (const change of [
      { best_score: BELOW + 1 },
      { run_started_at: hourAgo },
      { removed_at: hourAgo },
    ]) {
      expect((await table().update(change).eq('user_id', m.id)).error?.code).toBe('42501');
      expect((await table().update(change).eq('user_id', other.id)).error?.code).toBe('42501');
    }
    expect((await table().delete().eq('user_id', m.id)).error?.code).toBe('42501');
    expect((await table().delete().eq('user_id', other.id)).error?.code).toBe('42501');
    expect(
      (await rowless.client.from('game_scores').insert({ user_id: rowless.id, best_score: BELOW }))
        .error?.code,
    ).toBe('42501');

    expect([await rowOf(m), await rowOf(other)]).toEqual(before);
    expect(await rowOf(rowless)).toBeNull();
  });

  it('a Carza admin reads every row, and cannot change one directly either', async () => {
    const m = await member('lb-seen', BELOW);
    const before = await rowOf(m);
    const table = () => boss.client.from('game_scores');

    const { data, error } = await table().select(COLUMNS);
    expect(error).toBeNull();
    // None of these is the admin's own: the twelve players' rows, and the newcomer's.
    expect(data!.map((row) => row.user_id)).toEqual(
      expect.arrayContaining([...players.map((p) => p.id), m.id]),
    );

    const now = new Date().toISOString();
    for (const change of [{ best_score: 1 }, { removed_at: now }])
      expect((await table().update(change).eq('user_id', m.id)).error?.code).toBe('42501');
    expect((await table().delete().eq('user_id', m.id)).error?.code).toBe('42501');
    expect((await table().insert({ user_id: boss.id, best_score: 1 })).error?.code).toBe('42501');
    expect(await rowOf(m)).toEqual(before);
    expect(await rowOf(boss)).toBeNull();
  });
});

describe('game board, taking a member off', () => {
  it('an ordinary member cannot take anyone off, themselves included (42501), and nothing changes', async () => {
    const [m, target] = await Promise.all([member('lb-rival', BELOW), member('lb-target', BELOW)]);
    // A run in progress, which a removal would clear.
    await start(target);
    const before = [await rowOf(m), await rowOf(target)];

    expect((await remove(m, target)).error?.code).toBe('42501');
    expect((await remove(m, m)).error?.code).toBe('42501');
    // The same answer for a name with no score, so it cannot be used to find out who has played.
    expect((await remove(m, { username: 'lb_nobody_at_all' })).error?.code).toBe('42501');
    expect([await rowOf(m), await rowOf(target)]).toEqual(before);
  });

  it('an admin naming an unknown username, or a member with no score row, gets P0002', async () => {
    const idle = await member('lb-idle');
    const nobody = { username: `lb_nobody_${randomUUID().slice(0, 8)}` };

    expect((await remove(boss, nobody)).error?.code).toBe('P0002');
    expect((await remove(boss, idle)).error?.code).toBe('P0002');
    expect(await rowOf(idle)).toBeNull();
  });

  it('an admin takes a member off the board for everyone: the run in progress is cleared, the best kept, the admin recorded', async () => {
    const m = await topMember('lb-cheat');
    await start(m);
    const everyone = [anon(), placed(1).client, boss.client, m.client];
    // On every board to begin with.
    for (const client of everyone)
      expect(on(await board(client), m)).toMatchObject([{ score: CEILING }]);

    expect((await remove(boss, m)).error).toBeNull();

    for (const client of everyone) expect(on(await board(client), m)).toEqual([]);
    const row = await rowOf(m);
    expect(row).toMatchObject({ best_score: CEILING, run_started_at: null, removed_by: boss.id });
    expect(row!.removed_at).not.toBeNull();
  });

  it('a removed member outside the ten no longer gets a row of their own', async () => {
    const m = await member('lb-off', BELOW);
    expect(on(await board(m.client), m)).toEqual([
      { place: null, username: m.username, score: BELOW, you: true },
    ]);

    expect((await remove(boss, m)).error).toBeNull();

    const rows = await board(m.client);
    expect(on(rows, m)).toEqual([]);
    expect(rows.filter((row) => row.you)).toEqual([]);
  });

  it('a removed member starting a run changes nothing', async () => {
    const m = await member('lb-off', BELOW);
    expect((await remove(boss, m)).error).toBeNull();
    const removed = await rowOf(m);
    expect(removed).toMatchObject({ best_score: BELOW, run_started_at: null });

    expect((await start(m)).error).toBeNull();
    expect(await rowOf(m)).toEqual(removed);
  });

  it("a removed member's score is answered removed, with a best of 0, and is not saved", async () => {
    const m = await member('lb-off', BELOW);
    expect((await remove(boss, m)).error).toBeNull();
    const removed = await rowOf(m);

    await start(m);
    expect((await hand(m, 100)).data).toEqual([{ status: 'removed', best: 0 }]);
    expect(await rowOf(m)).toEqual(removed);
  });

  it('removing a member a second time changes nothing: the first removal stands', async () => {
    const [m, second] = await Promise.all([member('lb-off', BELOW), createCarzaAdmin('lb-admin2')]);
    expect((await remove(boss, m)).error).toBeNull();
    const first = await rowOf(m);
    expect(first!.removed_by).toBe(boss.id);

    expect((await remove(second, m)).error).toBeNull();
    expect(await rowOf(m)).toEqual(first);
  });
});

describe('game board, deleted accounts', () => {
  it('deleting an account deletes its score row', async () => {
    const m = await member('lb-leaver', BELOW);
    await start(m);
    expect(await rowOf(m)).not.toBeNull();

    expect((await m.client.rpc('delete_my_account')).error).toBeNull();
    expect(await rowOf(m)).toBeNull();
  });

  it('deleting the admin who removed a member leaves the removal standing, with no name on it', async () => {
    const [m, leaving] = await Promise.all([
      member('lb-off', BELOW),
      createCarzaAdmin('lb-admin-leaving'),
    ]);
    expect((await remove(leaving, m)).error).toBeNull();
    const removedAt = (await rowOf(m))!.removed_at;
    expect(removedAt).not.toBeNull();

    expect((await admin.auth.admin.deleteUser(leaving.id)).error).toBeNull();

    expect(await rowOf(m)).toMatchObject({
      best_score: BELOW,
      removed_at: removedAt,
      removed_by: null,
    });
    expect((await hand(m, 100)).data).toEqual([{ status: 'removed', best: 0 }]);
  });
});
