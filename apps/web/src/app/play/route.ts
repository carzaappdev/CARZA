import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { inAppGamePage } from '@/lib/coastal-drive-in-app';
import { COASTAL_DRIVE_PAGE } from '@/lib/coastal-drive-page';
import { hasPlayAccess, playMembersOnly } from '@/lib/play-pass';
import { FULL_EXPERIENCE } from '@/lib/stage';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };

// In the five-tab app the game is opened from Community and gets an Exit back to the feed. The launch
// app, where it is the waitlist's game, serves the kit's page as it is.
const PAGE = FULL_EXPERIENCE ? inAppGamePage() : COASTAL_DRIVE_PAGE;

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
