import type { NextRequest } from 'next/server';

/**
 * Whether a request was made by one of this site's own pages. Other sites can't post to a route that
 * asks this first, so nothing can be done there behind a visitor's back.
 */
export function sameOrigin(request: NextRequest) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  return !origin || (URL.canParse(origin) && new URL(origin).host === request.headers.get('host'));
}
