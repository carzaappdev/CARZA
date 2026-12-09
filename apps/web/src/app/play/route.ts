import { NextResponse } from 'next/server';
import { COASTAL_DRIVE_PAGE } from '@/lib/coastal-drive-page';
import { hasPlayAccess } from '@/lib/play-pass';

export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Robots-Tag': 'noindex' };

/**
 * Coastal Drive, for people who joined the waitlist in this browser (signed play pass cookie). Everyone
 * else goes to the waitlist at `/`. No account needed: the pass is the only check.
 */
export async function GET(request: Request) {
  if (!(await hasPlayAccess())) {
    return NextResponse.redirect(new URL('/', request.url), { status: 303, headers: PRIVATE });
  }
  return new NextResponse(COASTAL_DRIVE_PAGE, {
    headers: { ...PRIVATE, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
