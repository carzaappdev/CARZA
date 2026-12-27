import { NextResponse, type NextRequest } from 'next/server';
import { canonicalPath } from '@/lib/route-guard';
import { updateSession } from '@/lib/supabase/proxy';

export async function proxy(request: NextRequest) {
  // Temporary, on a test branch only: does this see requests for resized pictures on Vercel?
  if (request.nextUrl.pathname === '/_next/image')
    return new NextResponse('seen by the guard', { status: 418 });
  // `/%73earch` is `/search` spelled the long way. Send it to the plain address before anything else
  // looks at it: the guards compare text, and the host answers the encoded form with a server error.
  const plain = canonicalPath(request.nextUrl.pathname);
  if (plain !== request.nextUrl.pathname) {
    // Only the path changes, so this can never leave the site.
    const url = request.nextUrl.clone();
    url.pathname = plain;
    return NextResponse.redirect(url, 308);
  }
  return updateSession(request);
}

export const config = {
  // Everything except Next's build assets. No extension-based exclusions: a future /dealer/*.csv or
  // /account/*.txt route must still get the guard and session refresh.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
    { source: '/_next/image', has: [{ type: 'query', key: 't' }] },
  ],
};
