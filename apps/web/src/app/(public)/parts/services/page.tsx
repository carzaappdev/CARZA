import type { Metadata } from 'next';
import { searchServiceShops } from '@carza/db';
import { DEFAULT_SEARCH_RADIUS_MILES, typedSearchSchema } from '@carza/shared';
import { ZipPicker } from '@/components/events/zip-picker';
import { ServiceSearch } from '@/components/services/service-search';
import { ServiceTiles } from '@/components/services/service-tiles';
import { ShopCard } from '@/components/services/shop-card';
import { ShopResults, UnknownZip, type ShopListParams } from '@/components/services/shop-results';
import { nearWhere, type NearParams } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

type Params = Promise<NearParams & ShopListParams & { q?: string | string[] }>;

export async function generateMetadata({ searchParams }: { searchParams: Params }) {
  const typed = typedSearchSchema.parse((await searchParams).q);
  return {
    title: 'Services',
    // As on Cars: anything can be typed, so those pages are not ones for a search engine to keep.
    ...(typed ? { robots: { index: false } } : {}),
  } satisfies Metadata;
}

const HERE = '/parts/services';

const HEADING =
  'text-[1.3125rem] leading-[1.17] font-[780] tracking-[-.035em] @max-[338px]:text-[1.18rem]';

/** How many shops are featured under the services. Each service's own page lists all of its shops. */
const SHOPS_SHOWN = 6;

/**
 * Services, a section of Marketplace (full experience only; see lib/stage), in the look of Mahdy's
 * Services package (2026-12-29): the place, a search box and the six kinds of service, and under them the
 * shops CARZA features. What is typed in the box is searched for here (`?q=…`), in the services' place.
 * "Near" is what it is on a service's own page (`nearWhere`). In dark mode the screen is pure black, not
 * the app's own near-black: see `data-services` in globals.css.
 */
export default async function ServicesPage({ searchParams }: { searchParams: Params }) {
  const query = await searchParams;
  const typed = typedSearchSchema.parse(query.q);
  const viewer = await getViewer();
  const where = await nearWhere(await createClient(), query, viewer?.id ?? null);
  const place = where.query().toString();

  return (
    <div
      data-services
      className="@container mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-3 pt-2 pb-5"
    >
      <h1 className="sr-only">Services</h1>
      <section aria-labelledby="find">
        <div className="mb-1.5 flex min-h-11 flex-wrap items-center justify-between gap-x-2.5 px-[5px] @max-[338px]:px-0.5">
          <h2 id="find" className={HEADING}>
            Find a service
          </h2>
          <ZipPicker
            plain
            label={where.near ?? 'Near me'}
            zip={where.zip}
            path={typed ? `${HERE}?${new URLSearchParams({ q: typed })}` : HERE}
          />
        </div>
        <UnknownZip where={where} className="mb-3" />
        <ServiceSearch typed={typed ?? ''} place={place} />
        {typed ? (
          <ShopResults path={HERE} where={where} params={query} typed={typed} />
        ) : (
          <ServiceTiles place={place} />
        )}
      </section>
      {typed ? null : <FeaturedShops where={where} />}
    </div>
  );
}

/**
 * The shops CARZA features (Mahdy, 2026-12-13). Which shops is Claude's reading: the nearest to the viewer
 * first and, as for cars, where none is near them, shops everywhere with a line saying so.
 */
async function FeaturedShops({ where }: { where: Awaited<ReturnType<typeof nearWhere>> }) {
  const supabase = await createClient();
  const nearby = where.origin
    ? await searchServiceShops(supabase, {
        p_lat: where.origin.lat,
        p_lng: where.origin.lng,
        p_radius_miles: DEFAULT_SEARCH_RADIUS_MILES,
        p_limit: SHOPS_SHOWN,
      })
    : null;
  const local = nearby?.rows.length ? nearby : null;
  const noneNear = nearby !== null && local === null;
  const { rows, total } = local ?? (await searchServiceShops(supabase, { p_limit: SHOPS_SHOWN }));
  if (!rows.length) return null;

  return (
    <section aria-labelledby="shops" className="flex flex-col gap-3">
      <h2 id="shops" className={`${HEADING} px-[5px]`}>
        {local ? `Featured near ${where.near ?? 'you'}` : 'Featured shops'}
      </h2>
      {noneNear && (
        <p role="status" className="bg-muted rounded-lg px-4 py-3 text-sm">
          No shops within {DEFAULT_SEARCH_RADIUS_MILES} miles of {where.near ?? 'you'} yet. Showing
          shops everywhere.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {rows.map((shop) => (
          <li key={shop.dealership_id}>
            <ShopCard shop={shop} />
          </li>
        ))}
      </ul>
      {/* Not where none is near: a service's own page starts near the viewer too, so it is empty. */}
      {!noneNear && total !== null && total > rows.length && (
        <p className="text-muted-foreground px-[5px] text-sm">
          More shops under each service above.
        </p>
      )}
    </section>
  );
}
