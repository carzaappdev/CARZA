import { NextResponse, type NextRequest } from 'next/server';
import { canonicalPath } from '@/lib/route-guard';
import { updateSession } from '@/lib/supabase/proxy';

export async function proxy(request: NextRequest) {
  // Only a spelling that no page of ours uses gets here (see the matcher).
  if (request.nextUrl.pathname === '/_next/image') return new NextResponse(null, { status: 404 });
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
    // A picture goes by the plain address our pages use, and by no other spelling of it.
    {
      source: '/_next/image',
      missing: [{ type: 'query', key: 'url', value: '(https?:/)?/[\\w./:~-]+' }],
    },
  ],
};
