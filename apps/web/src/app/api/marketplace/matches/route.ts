import { NextResponse, type NextRequest } from 'next/server';
import { getSavedListingIds, type ListingCard } from '@carza/db';
import { filtersFromQuery } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { findListings, resolveListingSearch } from '@/lib/listing-search';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

/** How many cars the search screen shows as someone types; "Show all" opens the whole list. */
const SHOWN = 6;

/** What the search screen gets back: the first cars, how many there are in all, which are saved. */
export type Matches = { rows: ListingCard[]; total: number; nothingNear: boolean; saved: string[] };

/**
 * GET ?<a Marketplace search's query>: the cars the Marketplace's search screen shows while someone
 * types. The Cars page's own search (the same filters, read the same way, near the same place) with
 * the same reach: what the viewer could see on that page, visitors included (RLS applies).
 */
export async function GET(request: NextRequest) {
  if (!FULL_EXPERIENCE) return new NextResponse(null, { status: 404 });
  try {
    const [supabase, user] = await Promise.all([createClient(), getUser()]);
    const search = await resolveListingSearch(
      supabase,
      filtersFromQuery(request.nextUrl.search),
      user,
    );
    const { rows, total, nothingNear } = await findListings(supabase, search, SHOWN);
    const saved = user
      ? await getSavedListingIds(
          supabase,
          rows.map((r) => r.listing_id),
        )
      : [];
    const matches: Matches = { rows, total: total ?? rows.length, nothingNear, saved: [...saved] };
    return NextResponse.json(matches, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('marketplace matches failed', { code: (error as { code?: string }).code });
    return NextResponse.json({ error: 'Couldn’t load cars. Try again.' }, { status: 500 });
  }
}
