import { NextResponse, type NextRequest } from 'next/server';
import { getGameBoard, removeGameScore, startGameRun, submitGameScore } from '@carza/db';
import {
  fail,
  gameActionSchema,
  gameScoreMessage,
  ok,
  type ActionResult,
  type GameBoard,
} from '@carza/shared';
import { getUser, isAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { FULL_EXPERIENCE } from '@/lib/stage';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };
const reply = <T>(body: ActionResult<T>, status = 200) =>
  NextResponse.json(body, { status, headers });
// The board belongs to the full app. The launch app answers as if this address did not exist.
const notHere = () => new NextResponse(null, { status: 404, headers });
const errorCode = (error: unknown) => (error as { code?: string } | null)?.code;

/**
 * Coastal Drive's Top 10, for the game page (public/play/board.js). Open to everyone, signed in or not:
 * the database hands out only place, username and score, and marks the caller's own row.
 */
export async function GET() {
  if (!FULL_EXPERIENCE) return notHere();
  try {
    const supabase = await createClient();
    const [user, board] = await Promise.all([getUser(), getGameBoard(supabase)]);
    // Carza's own accounts are never ranked. The database leaves them out; this is so the page can say so.
    const { data: own } = user
      ? await supabase.from('profiles').select('role, official').eq('id', user.id).maybeSingle()
      : { data: null };
    const admin = own?.role === 'admin';
    return reply(
      ok<GameBoard>({
        ...board,
        signedIn: !!user,
        canRemove: admin,
        ranked: !(admin || own?.official),
      }),
    );
  } catch (error) {
    console.error('game: board failed', { code: errorCode(error) });
    return reply(fail('INTERNAL', 'The board couldn’t be loaded.'), 500);
  }
}

/**
 * What the game asks for a signed-in member: mark the start of a run, hand in its score, or (Carza
 * admins) take a member off the board. The run and the score are always the caller's own: the database
 * functions act for whoever is signed in and take no user id. They also decide what a score is worth
 * (a run counts once, and not for more points than it was long enough to earn), so nothing here trusts
 * the number beyond its shape.
 *
 * Requiring a JSON body means another site can't post here without a CORS preflight, which this route
 * doesn't answer.
 */
export async function POST(request: NextRequest) {
  if (!FULL_EXPERIENCE) return notHere();
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return reply(fail('VALIDATION', 'Unsupported request.'), 415);
  }
  // Nothing is read from a caller who is not signed in.
  const user = await getUser();
  if (!user) return reply(fail('UNAUTHENTICATED', 'Log in to get on the board.'), 401);
  const parsed = gameActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(fail('VALIDATION', 'Unsupported request.'), 400);

  const action = parsed.data;
  try {
    const supabase = await createClient();
    switch (action.do) {
      case 'start':
        await startGameRun(supabase);
        return reply(ok(null));
      case 'score': {
        const { status, best } = await submitGameScore(supabase, action.score);
        return reply(ok({ status, best, message: gameScoreMessage(status, best) }));
      }
      case 'remove':
        // The database checks this again for itself.
        if (!(await isAdmin())) {
          return reply(fail('FORBIDDEN', 'Only Carza admins can do that.'), 403);
        }
        await removeGameScore(supabase, action.username);
        return reply(ok(null));
    }
  } catch (error) {
    const code = errorCode(error);
    if (code === '42501') return reply(fail('FORBIDDEN', 'You can’t do that.'), 403);
    if (code === 'P0002') return reply(fail('NOT_FOUND', 'That member isn’t on the board.'), 404);
    // More runs started than anyone can play (the database's limit).
    if (code === 'CZ429') return reply(fail('RATE_LIMITED', 'Slow down a little.'), 429);
    console.error(`game: ${action.do} failed`, { code });
    return reply(fail('INTERNAL', 'Something went wrong on our side. Please try again.'), 500);
  }
}
