import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { gamePage } from '@/lib/coastal-drive-game-page';
import { hasPlayAccess, playBoardOn, playMembersOnly } from '@/lib/play-pass';
import { FULL_EXPERIENCE } from '@/lib/stage';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };
// The kit's page with CARZA's additions: speed only, the Top 10 unless it is switched off, and, in the
// full app, where the game has a tab of its own, an Exit back to the feed.
const PAGE = gamePage(undefined, { board: playBoardOn(), exit: FULL_EXPERIENCE });

/**
 * Coastal Drive. Open to everyone, unless COASTAL_DRIVE_MEMBERS_ONLY=true: then only browsers holding a
 * play pass (they joined the waitlist) and signed-in members get the game, and everyone else goes to `/`
 * (the waitlist, or the welcome screen once the app is open).
 */
export async function GET(request: Request) {
  if (playMembersOnly() && !(await hasPlayAccess()) && !(await getUser())) {
    return NextResponse.redirect(new URL('/', request.url), { status: 303, headers: HEADERS });
  }
  return new NextResponse(PAGE, {
    headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
