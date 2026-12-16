import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { SearchXIcon, XIcon } from 'lucide-react';
import { getListingInsights, getPostalCode, getSavedListingIds, searchListings } from '@carza/db';
import {
  DEFAULT_SEARCH_RADIUS_MILES,
  SEARCH_MAX_PAGE,
  SEARCH_PAGE_SIZE,
  filterChips,
  parseSearchFilters,
  searchHref,
  toSearchArgs,
  type SearchFilters as Filters,
} from '@carza/shared';
import { WhereYouDrive } from '@/components/account/where-you-drive';
import { EmptyState } from '@/components/feedback/empty-state';
import { EstimateNote } from '@/components/listings/estimate-note';
import { ListingCard } from '@/components/listings/listing-card';
import { ListingSearch } from '@/components/listings/listing-search';
import { MobileFilters } from '@/components/listings/mobile-filters';
import { SearchFilters } from '@/components/listings/search-filters';
import { SortSelect } from '@/components/listings/sort-select';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { getDealerDoor } from '@/lib/dealer-door';
import { ownPlace } from '@/lib/near';
import { LOCATION_ASKED } from '@/lib/search';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';
import { getViewer } from '@/lib/viewer';

const href = (f: Filters, patch: Partial<Filters> = {}) => searchHref(f, patch) as Route;

/** Everything the page and its metadata need, resolved from the URL. Cached per request. */
const resolveSearch = cache(async (query: string) => {
  const filters = parseSearchFilters(JSON.parse(query) as Record<string, unknown>);
  const { makes, models } = await getCatalog();
  const make = makes.find((m) => m.slug === filters.make);
  const makeModels = make ? models.filter((m) => m.make_id === make.id) : [];
  const model = makeModels.find((m) => m.slug === filters.model);
  const supabase = await createClient();
  const postal = filters.zip ? await getPostalCode(supabase, filters.zip) : null;
  const coords = filters.lat !== undefined && filters.lng !== undefined;
  // Local first, nationwide as an option (Mahdy, 2026-12-12). `home` is the viewer's own place, looked
  // up only when the link names none (a ZIP code we don't know still counts as naming one: that link
  // lists everywhere and says so). `local` is the place the list is kept near: `home`, unless the
  // link says "nationwide".
  const named = filters.zip !== undefined || coords;
  const viewer = named ? null : await getUser();
  const home = named ? null : await ownPlace(supabase, viewer?.id ?? null);
  const local = filters.nationwide ? null : home;
  // A member with no home saved is asked where they drive, once: "Not now" is kept with the account.
  // Not on a search that names a place of its own: they are in the middle of that. And not in a
  // business's login: its Marketplace tab is for seeing the cars, and the question is a member's.
  const ask =
    viewer !== null &&
    !home?.saved &&
    viewer.user_metadata[LOCATION_ASKED] !== true &&
    (await getDealerDoor()) === null;
  const located = postal !== null || coords || local !== null;
  // Unknown slugs and ZIP codes are dropped rather than matching nothing; "closest first" needs a location.
  const applied: Filters = {
    ...filters,
    make: make?.slug,
    model: model?.slug,
    zip: postal?.code,
    sort: filters.sort === 'distance' && !located ? undefined : filters.sort,
  };
  const place = postal
    ? postal.city
      ? `${postal.city}, ${postal.region} ${postal.code}`
      : postal.code
    : coords
      ? 'your location'
      : undefined;
  const heading = [make?.name, model?.name].filter(Boolean).join(' ') || 'Cars';
  return {
    filters,
    applied,
    makes,
    makeModels,
    make,
    model,
    postal,
    place,
    heading,
    home,
    local,
    ask,
  };
});

export async function generateMetadata({ searchParams }: PageProps<'/search'>): Promise<Metadata> {
  const { applied, heading, place, postal } = await resolveSearch(
    JSON.stringify(await searchParams),
  );
  const near = postal?.city ? ` near ${postal.city}, ${postal.region}` : '';
  return {
    title: `${heading} for sale${near}`,
    description: `Shop ${heading.toLowerCase()} for sale${place && postal ? ` near ${place}` : ''} from local dealers and private sellers, with price ratings on every car.`,
    // Anything can be typed in the search box: those pages are not ones for a search engine to keep.
    ...(applied.q ? { robots: { index: false } } : {}),
  };
}

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const resolved = await resolveSearch(JSON.stringify(await searchParams));
  const { filters, applied, makes, makeModels, make, model, postal, heading, home, local, ask } =
    resolved;

  const supabase = await createClient();
  const args = (origin: { lat: number; lng: number } | undefined) =>
    toSearchArgs(applied, { makeId: make?.id, modelId: model?.id, origin });
  const [user, viewer, door, asked] = await Promise.all([
    getUser(),
    getViewer(),
    getDealerDoor(),
    searchListings(supabase, args(postal ?? local?.origin)),
  ]);
  // Nothing near the viewer's own place (not just nothing on this page of it): the same search
  // everywhere instead, and a line saying so, so the Marketplace is never empty where Carza has no
  // dealer yet. If that finds nothing either, the list stays local and says there are no matches.
  let found = asked;
  let nothingNear = false;
  if (local && asked.rows.length === 0) {
    // No rows and no total: a page past the end of the local list, so ask how long that list is.
    const nearbyTotal =
      asked.total ??
      (await searchListings(supabase, { ...args(local.origin), p_offset: 0, p_limit: 1 })).total;
    if (nearbyTotal === 0) {
      const everywhere = await searchListings(supabase, args(undefined));
      if (everywhere.rows.length > 0) {
        nothingNear = true;
        found = everywhere;
      }
    }
  }
  const { rows, total } = found;
  const near = local && !nothingNear ? local.near : undefined;
  const place = resolved.place ?? near;
  const ids = rows.map((r) => r.listing_id);
  const [insights, saved] = await Promise.all([
    getListingInsights(supabase, ids),
    user ? getSavedListingIds(supabase, ids) : Promise.resolve(new Set<string>()),
  ]);

  const page = applied.page ?? 1;
  const lastPage = total ? Math.min(Math.ceil(total / SEARCH_PAGE_SIZE), SEARCH_MAX_PAGE) : 1;
  const chips = filterChips(applied, { make: make?.name, model: model?.name, place });
  const filterProps = { filters: applied, makes, models: makeModels, near };
  // The filter forms start over when a filter changes, but not at every letter typed in the search box.
  const filtersKey = href(applied, { q: undefined });
  const unknownZip = filters.zip !== undefined && !postal;
  const miles = applied.radius ?? DEFAULT_SEARCH_RADIUS_MILES;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside aria-label="Filters" className="hidden lg:block">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-2">
            <SearchFilters key={filtersKey} {...filterProps} autoApply idPrefix="d" />
          </div>
        </aside>

        <section aria-labelledby="results-heading" className="flex min-w-0 flex-col gap-5">
          <header className="flex flex-col gap-4">
            <ListingSearch filters={applied} />
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div>
                {/* Focusable from code only: where the question below hands focus when it goes. The
                    ring shows for someone using the keyboard, so they can see where they are. */}
                <h1
                  id="results-heading"
                  tabIndex={-1}
                  className="font-display focus-visible:ring-ring/50 rounded-md text-2xl font-bold tracking-tight outline-none focus-visible:ring-[3px] sm:text-3xl"
                >
                  {heading} for sale
                  {place && <span className="text-muted-foreground"> near {place}</span>}
                </h1>
                <p className="text-muted-foreground mt-1 text-sm" aria-live="polite">
                  {total === null
                    ? 'No more results'
                    : `${total.toLocaleString('en-US')} ${total === 1 ? 'match' : 'matches'}`}
                  {total ? ' · Price ratings compare each car with similar ones' : ''}
                </p>
              </div>
              {/* Members with Carza's badge sell their own cars here too (Mahdy, 2026-12-14). Not
                  in a business's login: its Marketplace tab is for seeing the cars, and selling
                  your own is a member's. */}
              {viewer?.badge && !door ? (
                <Button asChild variant="outline" size="sm" className="rounded-full">
                  <Link href="/account/listings/new">Sell your car</Link>
                </Button>
              ) : null}
            </div>

            {ask && <WhereYouDrive after="results-heading" />}

            {home && !nothingNear && (
              <nav aria-label="Search area" className="flex flex-wrap gap-2">
                {(
                  [
                    [`Near ${home.near}`, undefined],
                    ['Nationwide', '1'],
                  ] as const
                ).map(([label, nationwide]) => (
                  <Link
                    key={label}
                    // "Closest first" has nothing to measure from nationwide.
                    href={href(applied, {
                      nationwide,
                      page: undefined,
                      sort: nationwide && applied.sort === 'distance' ? undefined : applied.sort,
                    })}
                    aria-current={applied.nationwide === nationwide ? 'true' : undefined}
                    className={cn(
                      'focus-visible:ring-ring/50 inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]',
                      applied.nationwide === nationwide
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                    )}
                  >
                    {label}
                  </Link>
                ))}
              </nav>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <MobileFilters key={filtersKey} {...filterProps} activeCount={chips.length} />
              <SortSelect filters={applied} located={place !== undefined} />
            </div>

            {chips.length > 0 && (
              <ul className="flex flex-wrap items-center gap-2" aria-label="Active filters">
                {chips.map((chip) => (
                  <li key={chip.key}>
                    <Link
                      href={href(applied, chip.remove)}
                      scroll={false}
                      className="bg-secondary text-secondary-foreground hover:bg-accent focus-visible:ring-ring/50 inline-flex min-h-9 items-center gap-1.5 rounded-full py-1 pr-2 pl-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
                    >
                      {chip.label}
                      <XIcon aria-hidden className="size-4 opacity-70" />
                      <span className="sr-only">(remove filter)</span>
                    </Link>
                  </li>
                ))}
                <li>
                  <Link
                    href="/search"
                    className="text-muted-foreground hover:text-foreground px-2 text-sm font-medium underline-offset-4 hover:underline"
                  >
                    Clear all
                  </Link>
                </li>
              </ul>
            )}
          </header>

          {unknownZip && (
            <p role="status" className="bg-muted rounded-lg px-4 py-3 text-sm">
              We don’t recognize the ZIP code {filters.zip}, so we’re showing cars everywhere.
            </p>
          )}
          {nothingNear && local && (
            <p role="status" className="bg-muted rounded-lg px-4 py-3 text-sm">
              {chips.length === 0 && !applied.q
                ? `Nothing for sale within ${miles} miles of ${local.near} yet. Showing cars everywhere.`
                : `No matches within ${miles} miles of ${local.near}. Showing matches everywhere.`}
            </p>
          )}

          {rows.length > 0 ? (
            <>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((listing, i) => (
                  <li key={listing.listing_id} className="flex">
                    <ListingCard
                      listing={listing}
                      insight={insights.get(listing.listing_id)}
                      saved={saved.has(listing.listing_id)}
                      signedIn={user !== null}
                      priority={i < 3}
                    />
                  </li>
                ))}
              </ul>
              <EstimateNote />
            </>
          ) : (
            <EmptyState
              Icon={SearchXIcon}
              title={
                total === null
                  ? 'You’ve reached the end'
                  : applied.q && chips.length === 0
                    ? `No cars match “${applied.q}”`
                    : 'No cars match these filters'
              }
              body={
                total === null
                  ? 'There are no more results for this search.'
                  : chips.length > 0
                    ? 'Try a wider distance, a higher price, or remove a filter or two.'
                    : applied.q
                      ? 'Search by year, make, model or trim, like “2019 F-150” or “Range Rover”.'
                      : 'Check back soon. New cars are listed every day.'
              }
              action={
                <Button asChild>
                  <Link href={total === null ? href(applied, { page: undefined }) : '/search'}>
                    {total === null
                      ? 'Back to the first page'
                      : applied.q && chips.length === 0
                        ? 'Clear search'
                        : 'Clear all filters'}
                  </Link>
                </Button>
              }
            />
          )}

          {total !== null && lastPage > 1 && (
            <Pagination page={page} lastPage={lastPage} link={(p) => href(applied, { page: p })} />
          )}
        </section>
      </div>
    </div>
  );
}

/** Previous / numbered pages around the current one / Next. */
function Pagination({
  page,
  lastPage,
  link,
}: {
  page: number;
  lastPage: number;
  link: (page: number) => Route;
}) {
  const nearby = [1, page - 1, page, page + 1, lastPage].filter(
    (p, i, all) => p >= 1 && p <= lastPage && all.indexOf(p) === i,
  );
  nearby.sort((a, b) => a - b);
  const item =
    'focus-visible:ring-ring/50 grid min-h-11 min-w-11 place-items-center rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-[3px]';
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-1 pt-4">
      {page > 1 && (
        <Link href={link(page - 1)} className={`${item} hover:bg-accent`}>
          Previous
        </Link>
      )}
      {nearby.map((p, i) => (
        <span key={p} className="flex items-center gap-1">
          {i > 0 && p - (nearby[i - 1] ?? p) > 1 && (
            <span aria-hidden className="text-muted-foreground px-1">
              …
            </span>
          )}
          {p === page ? (
            <span aria-current="page" className={`${item} bg-primary text-primary-foreground`}>
              {p}
            </span>
          ) : (
            <Link href={link(p)} className={`${item} hover:bg-accent`} aria-label={`Page ${p}`}>
              {p}
            </Link>
          )}
        </span>
      ))}
      {page < lastPage && (
        <Link href={link(page + 1)} className={`${item} hover:bg-accent`}>
          Next
        </Link>
      )}
    </nav>
  );
}
