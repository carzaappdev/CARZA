import { NextResponse, type NextRequest } from 'next/server';
import {
  getWaitlistBoard,
  nameWaitlistPlayer,
  removeWaitlistPlayer,
  startWaitlistRun,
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
  type GameBoard,
} from '@carza/shared';
import { serverEnv } from '@/env/server';
import { getUser, isAdmin } from '@/lib/auth';
import { playBoardOn, playPassId } from '@/lib/play-pass';
import { sameOrigin } from '@/lib/same-origin';
import { senderHash } from '@/lib/sender-hash';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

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
// For someone who is not a player yet. With Coming Soon on, the home page is the waitlist.
const JOIN = { label: 'Join the waitlist', href: '/' };

/**
 * Coastal Drive's Top 10, for the game page (public/play/board.js). Open to everyone: the database
 * hands out only place, name and top speed, and marks the row of this browser's play pass.
 */
export async function GET() {
  if (!playBoardOn()) return switchedOff();
  const secret = createAdminClient();
  if (!secret) return notSetUp();
  try {
    const pass = await playPassId();
    const [board, canRemove] = await Promise.all([getWaitlistBoard(secret, pass), isAdmin()]);
    return reply(ok<GameBoard>({ ...board, player: !!pass, join: JOIN, canRemove }));
  } catch (error) {
    console.error('game: board failed', { code: errorCode(error) });
    return reply(fail('INTERNAL', 'The board couldn’t be loaded.'), 500);
  }
}

/**
 * What the game asks for a player: mark the start of a run, hand in its top speed, choose their name.
 *
 * There are no accounts on the waitlist, so there is no user to verify for a player. The play pass is
 * who they are: a signed, HttpOnly cookie a browser is given when it joins the waitlist. Its signature
 * is checked here and its random id is the player. The run, the speed and the name are always that
 * pass's own, never an id from the request. The database is called with the secret key, because nothing
 * else can vouch for a pass, and it decides what a speed is worth (a run counts once, and not for more
 * than it was long enough to reach) and which names are free.
 *
 * Taking a player off the board is the one thing done as a signed-in user: a Carza admin, checked here
 * and again by the database.
 *
 * Only this site's own pages may post here. Requiring a JSON body means another site couldn't anyway
 * without a CORS preflight, which this route doesn't answer, and the pass and the admin's session are
 * SameSite=Lax as well.
 */
export async function POST(request: NextRequest) {
  if (!playBoardOn()) return switchedOff();
  if (!sameOrigin(request)) return reply(fail('FORBIDDEN', 'Not allowed.'), 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return reply(fail('VALIDATION', 'Unsupported request.'), 415);
  }
  // Nothing is read from a caller who is neither a player nor signed in.
  const pass = await playPassId();
  if (!pass && !(await getUser())) {
    return reply(fail('UNAUTHENTICATED', 'Join the waitlist to get on the board.'), 401);
  }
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
      await removeWaitlistPlayer(await createClient(), action.username);
      return reply(ok(null));
    }

    if (!pass) return reply(fail('UNAUTHENTICATED', 'Join the waitlist to get on the board.'), 401);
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
  } catch (error) {
    const code = errorCode(error);
    if (code === '42501') return reply(fail('FORBIDDEN', 'You can’t do that.'), 403);
    if (code === 'P0002') return reply(fail('NOT_FOUND', 'That player isn’t on the board.'), 404);
    // More new players from one place than the board takes in an hour (the database's limit).
    if (code === 'CZ429') return reply(fail('RATE_LIMITED', 'Slow down a little.'), 429);
    console.error(`game: ${action.do} failed`, { code });
    return reply(fail('INTERNAL', 'Something went wrong on our side. Please try again.'), 500);
  }
}
