import { NextResponse } from 'next/server';
import { COASTAL_DRIVE_PAGE } from '@/lib/coastal-drive-page';
import { hasPlayAccess, playMembersOnly } from '@/lib/play-pass';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };

/**
 * Coastal Drive. Open to everyone, unless COASTAL_DRIVE_MEMBERS_ONLY=true: then only browsers holding a
 * play pass (they joined the waitlist) get the game, and everyone else goes to the waitlist at `/`.
 */
export async function GET(request: Request) {
  if (playMembersOnly() && !(await hasPlayAccess())) {
    return NextResponse.redirect(new URL('/', request.url), { status: 303, headers: HEADERS });
  }
  return new NextResponse(COASTAL_DRIVE_PAGE, {
    headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
