import type { ReactNode } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { MapPinIcon } from 'lucide-react';
import { searchServiceShops } from '@carza/db';
import { DEFAULT_SEARCH_RADIUS_MILES, type ServiceCategorySlug } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { TabLink, TabRow } from '@/components/layout/tab-row';
import type { nearWhere } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';
import { ShopCard } from './shop-card';

/** What a list's own links add to its address: the distance and the page. */
export type ShopListParams = Record<'r' | 'page', string | string[] | undefined>;
type Where = Awaited<ReturnType<typeof nearWhere>>;

const RADII = [10, 25, 50, 100] as const;
const PAGE_SIZE = 24;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

/** Says why shops from everywhere are listed for a ZIP code that Carza can't place. */
export function UnknownZip({ where, className }: { where: Where; className?: string }) {
  return where.zip && !where.origin ? (
    <p role="status" className={cn('bg-muted rounded-lg px-4 py-3 text-sm', className)}>
      We don’t recognize the ZIP code {where.zip}, so we’re showing shops everywhere.
    </p>
  ) : null;
}

/**
 * The shops for one kind of service, or for what someone typed: nearest first once we know where "near"
 * is, with "Nationwide" beside the distances (Mahdy, 2026-12-12: local first, nationwide as an option).
 * Only shops CARZA has approved, and that have not paused their own listing, are ever returned: where
 * there are none it says so instead of listing anyone. A typed search that finds nothing near the viewer
 * looks everywhere, as the cars do, until they pick a distance themselves.
 *
 * `path` is the screen it is on; `children` go before the distances.
 */
export async function ShopResults({
  path,
  where,
  params,
  category,
  typed,
  children,
}: {
  path: string;
  where: Where;
  params: ShopListParams;
  category?: ServiceCategorySlug;
  typed?: string;
  children?: ReactNode;
}) {
  const picked = RADII.find((r) => String(r) === one(params.r));
  const radius = picked ?? DEFAULT_SEARCH_RADIUS_MILES;
  const page = Math.min(Math.max(Math.trunc(Number(one(params.page))) || 1, 1), 40);
  const supabase = await createClient();
  // Nationwide is searched with no place at all (the search's distance stops at 500 miles), so it is
  // listed by name, not nearest first.
  const search = (nationwide: boolean) =>
    searchServiceShops(supabase, {
      p_category: category,
      p_q: typed,
      p_lat: nationwide ? undefined : where.origin?.lat,
      p_lng: nationwide ? undefined : where.origin?.lng,
      p_radius_miles: radius,
      p_limit: PAGE_SIZE,
      p_offset: (page - 1) * PAGE_SIZE,
    });
  const asked = one(params.r) === 'all';
  const first = await search(asked);
  const noneNear = Boolean(
    typed && where.origin && !asked && !picked && page === 1 && !first.rows.length,
  );
  const nationwide = asked || noneNear;
  const { rows, total } = noneNear ? await search(true) : first;
  const near = nationwide ? null : where.near;

  // Keeps the chosen place, and what was typed, when the distance or the page changes.
  const href = (next: { r?: number | 'all'; page?: number }) => {
    const q = where.query();
    if (typed) q.set('q', typed);
    const r = next.r ?? (nationwide ? 'all' : radius);
    if (typed || r !== DEFAULT_SEARCH_RADIUS_MILES) q.set('r', String(r));
    if (next.page && next.page > 1) q.set('page', String(next.page));
    const s = q.toString();
    return (s ? `${path}?${s}` : path) as Route;
  };
  const more = total !== null && page * PAGE_SIZE < total;
  const nothing =
    page > 1
      ? { title: 'No more shops', body: 'That’s everyone listed here.' }
      : typed
        ? {
            title: near ? `No match within ${radius} miles of ${near}` : `No shops for “${typed}”`,
            body: near
              ? 'Try a wider distance, or Nationwide.'
              : 'Try a shop’s name, or another word for the service. Shops appear here once CARZA has approved them.',
          }
        : near
          ? {
              title: `No shops within ${radius} miles of ${near}`,
              body: 'Try a wider distance, or Nationwide. Shops appear here once CARZA has approved them.',
            }
          : {
              title: 'No shops listed yet',
              body: 'Carza doesn’t have an approved shop for this service to show here yet. When shops join, the ones near you will appear on this screen.',
            };

  return (
    <div className="flex flex-col gap-5">
      {children || where.origin ? (
        <div className="flex flex-wrap items-center gap-2">
          {children}
          {where.origin ? (
            // All five on one line of a phone, sharing its width.
            <TabRow aria-label="Distance" className="flex w-full flex-wrap gap-1 sm:w-auto">
              {([...RADII, 'all'] as const).map((r) => (
                <TabLink
                  key={r}
                  href={href({ r })}
                  selected={r === 'all' ? nationwide : !nationwide && r === radius}
                  current="true"
                  className="focus-visible:ring-ring/50 data-selected:bg-primary data-selected:text-primary-foreground data-selected:border-primary not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground not-data-selected:hover:bg-accent flex h-9 grow items-center justify-center rounded-full border px-1.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-[3px] sm:grow-0 sm:px-3"
                >
                  {r === 'all' ? 'Nationwide' : `${r} mi`}
                </TabLink>
              ))}
            </TabRow>
          ) : null}
        </div>
      ) : null}

      {rows.length ? (
        <>
          {typed ? (
            <p role="status" className="px-[5px] text-sm">
              {total} {total === 1 ? 'shop' : 'shops'} for “{typed}”
              {noneNear
                ? `, none within ${radius} miles of ${where.near ?? 'you'}. Showing shops everywhere.`
                : null}
            </p>
          ) : null}
          <ul className="flex flex-col gap-3">
            {rows.map((shop) => (
              <li key={shop.dealership_id}>
                <ShopCard shop={shop} />
              </li>
            ))}
          </ul>
          {page > 1 || more ? (
            <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
              {page > 1 ? (
                <Link
                  href={href({ page: page - 1 })}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  Previous
                </Link>
              ) : (
                <span />
              )}
              {more ? (
                <Link
                  href={href({ page: page + 1 })}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  More shops
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      ) : (
        <div role={typed ? 'status' : undefined}>
          <EmptyState Icon={MapPinIcon} {...nothing} />
        </div>
      )}
    </div>
  );
}
