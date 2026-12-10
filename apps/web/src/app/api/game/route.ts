import { NextResponse, type NextRequest } from 'next/server';
import {
  getGameBoard,
  getWaitlistBoard,
  nameWaitlistPlayer,
  removeGameScore,
  removeWaitlistPlayer,
  startGameRun,
  startWaitlistRun,
  submitGameScore,
  submitWaitlistSpeed,
} from '@carza/db';
import {
  fail,
  gameActionSchema,
  gameNameAllowed,
  gameNameMessage,
  gameScoreMessage,
  ok,
  type ActionResult,
  type GameAction,
  type GameBoard,
} from '@carza/shared';
import { serverEnv } from '@/env/server';
import { getUser, isAdmin } from '@/lib/auth';
import { playBoardOn, playPassId } from '@/lib/play-pass';
import { sameOrigin } from '@/lib/same-origin';
import { senderHash } from '@/lib/sender-hash';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Coastal Drive's Top 10, for the game page (public/play/board.js). One address, two boards:
//
//   * In the full app the players are signed-in members, listed by @username. Every call is made as the
//     member themselves, and the database functions act for whoever is signed in.
//   * On the waitlist (the launch build, while Coming Soon is on) there are no accounts. The players are
//     people who joined the waitlist, each under a name they choose once.
//
// Which one this build serves is fixed when it is built (lib/stage), so a request never picks.

const headers = { 'Cache-Control': 'private, no-store' };
const reply = <T>(body: ActionResult<T>, status = 200) =>
  NextResponse.json(body, { status, headers });
const errorCode = (error: unknown) => (error as { code?: string } | null)?.code;
const notSetUp = () => {
  console.error('game: SUPABASE_SECRET_KEY is not configured');
  return reply(fail('INTERNAL', 'The board isn’t switched on yet.'), 500);
};
// COASTAL_DRIVE_BOARD=off: there is no board, and the game's page doesn't ask for one.
const switchedOff = () => reply(fail('NOT_FOUND', 'Not found.'), 404);
// For someone who is not a player yet: where to go, and the words on the link.
const JOIN = FULL_EXPERIENCE
  ? { label: 'Log in', href: '/sign-in?next=%2Fplay' }
  : // With Coming Soon on, the home page is the waitlist.
    { label: 'Join the waitlist', href: '/' };
const notAPlayer = () => reply(fail('UNAUTHENTICATED', `${JOIN.label} to get on the board.`), 401);

/** The app's board. The database leaves Carza's own accounts out; `notice` is so the page can say so. */
async function membersBoard() {
  const supabase = await createClient();
  const [user, board] = await Promise.all([getUser(), getGameBoard(supabase)]);
  const { data: own } = user
    ? await supabase.from('profiles').select('role, official').eq('id', user.id).maybeSingle()
    : { data: null };
  const admin = own?.role === 'admin';
  return reply(
    ok<GameBoard>({
      ...board,
      player: !!user,
      needsName: false,
      join: JOIN,
      canRemove: admin,
      ...(admin || own?.official ? { notice: 'Carza’s own accounts aren’t ranked.' } : {}),
    }),
  );
}

/** The waitlist's board. Only place, name and top speed leave the database, and the row of this browser's play pass is marked. */
async function waitlistBoard() {
  const secret = createAdminClient();
  if (!secret) return notSetUp();
  const pass = await playPassId();
  const [board, canRemove] = await Promise.all([getWaitlistBoard(secret, pass), isAdmin()]);
  return reply(ok<GameBoard>({ ...board, player: !!pass, join: JOIN, canRemove }));
}

/** Open to everyone, signed in or not, on either board. */
export async function GET() {
  if (!playBoardOn()) return switchedOff();
  try {
    return await (FULL_EXPERIENCE ? membersBoard() : waitlistBoard());
  } catch (error) {
    console.error('game: board failed', { code: errorCode(error) });
    return reply(fail('INTERNAL', 'The board couldn’t be loaded.'), 500);
  }
}

type PlayerAction = Exclude<GameAction, { do: 'remove' }>;

/** A signed-in member's run. The database functions take no user id: they act for whoever is signed in. */
async function memberAction(action: PlayerAction) {
  const supabase = await createClient();
  switch (action.do) {
    case 'start':
      await startGameRun(supabase);
      return reply(ok(null));
    case 'score': {
      const { status, best } = await submitGameScore(supabase, action.score);
      return reply(ok({ status, best, message: gameScoreMessage(status, best) }));
    }
    case 'name':
      // Members go by their @username.
      return reply(fail('VALIDATION', 'Unsupported request.'), 400);
  }
}

/**
 * A waitlist player's run or name. There is no user to verify: the play pass is who they are, a signed,
 * HttpOnly cookie a browser is given when it joins the waitlist. Its signature was checked and its
 * random id is the player, never an id from the request. The database is called with the secret key,
 * because nothing else can vouch for a pass.
 */
async function waitlistAction(action: PlayerAction, pass: string | null) {
  if (!pass) return notAPlayer();
  const secret = createAdminClient();
  const key = serverEnv.SUPABASE_SECRET_KEY;
  if (!secret || !key) return notSetUp();
  switch (action.do) {
    case 'start':
      // Hashed under the board's own label, so a player's row shares no value with a waitlist signup.
      await startWaitlistRun(secret, pass, await senderHash(key, 'coastal-drive-board:'));
      return reply(ok(null));
    case 'score': {
      const { status, best } = await submitWaitlistSpeed(secret, pass, action.score);
      return reply(ok({ status, best, message: gameScoreMessage(status, best) }));
    }
    case 'name': {
      // A name the board won't show is answered like one somebody has, with no word on why.
      const status = gameNameAllowed(action.name)
        ? await nameWaitlistPlayer(secret, pass, action.name)
        : 'taken';
      return reply(ok({ status, message: gameNameMessage(status) }));
    }
  }
}

/**
 * What the game asks for a player: mark the start of a run, hand in its top speed, choose their name
 * (the waitlist's board), or, for Carza admins, take a player off the board. The run, the speed and the
 * name are always the caller's own. The database decides what a speed is worth (a run counts once, and
 * not for more than it was long enough to reach) and which names are free, so nothing here trusts a
 * number beyond its shape.
 *
 * Taking a player off is done as the signed-in admin on both boards, checked here and again by the
 * database.
 *
 * Only this site's own pages may post here. Requiring a JSON body means another site couldn't anyway
 * without a CORS preflight, which this route doesn't answer, and the pass and the session are
 * SameSite=Lax as well.
 */
export async function POST(request: NextRequest) {
  if (!playBoardOn()) return switchedOff();
  if (!sameOrigin(request)) return reply(fail('FORBIDDEN', 'Not allowed.'), 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return reply(fail('VALIDATION', 'Unsupported request.'), 415);
  }
  // Nothing is read from a caller who is neither a player nor signed in.
  const pass = FULL_EXPERIENCE ? null : await playPassId();
  if (!pass && !(await getUser())) return notAPlayer();
  const parsed = gameActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reply(
      fail('VALIDATION', parsed.error.issues[0]?.message ?? 'Unsupported request.'),
      400,
    );
  }

  const action = parsed.data;
  try {
    if (action.do === 'remove') {
      // The database checks this again for itself.
      if (!(await isAdmin())) {
        return reply(fail('FORBIDDEN', 'Only Carza admins can do that.'), 403);
      }
      const supabase = await createClient();
      await (FULL_EXPERIENCE
        ? removeGameScore(supabase, action.username)
        : removeWaitlistPlayer(supabase, action.username));
      return reply(ok(null));
    }
    return await (FULL_EXPERIENCE ? memberAction(action) : waitlistAction(action, pass));
  } catch (error) {
    const code = errorCode(error);
    if (code === '42501') return reply(fail('FORBIDDEN', 'You can’t do that.'), 403);
    if (code === 'P0002') return reply(fail('NOT_FOUND', 'That player isn’t on the board.'), 404);
    // More than anyone can play: the database's limit on runs started, or on new players from one place.
    if (code === 'CZ429') return reply(fail('RATE_LIMITED', 'Slow down a little.'), 429);
    console.error(`game: ${action.do} failed`, { code });
    return reply(fail('INTERNAL', 'Something went wrong on our side. Please try again.'), 500);
  }
}
