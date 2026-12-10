import { NextResponse } from 'next/server';
import { gamePage } from '@/lib/coastal-drive-game-page';
import { hasPlayAccess, playBoardOn, playMembersOnly } from '@/lib/play-pass';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };
// The kit's page with CARZA's additions: speed only, and the Top 10 unless it is switched off.
const PAGE = gamePage(undefined, playBoardOn());

/**
 * Coastal Drive. Open to everyone, unless COASTAL_DRIVE_MEMBERS_ONLY=true: then only browsers holding a
 * play pass (they joined the waitlist) get the game, and everyone else goes to the waitlist at `/`.
 */
export async function GET(request: Request) {
  if (playMembersOnly() && !(await hasPlayAccess())) {
    return NextResponse.redirect(new URL('/', request.url), { status: 303, headers: HEADERS });
  }
  return new NextResponse(PAGE, {
    headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
