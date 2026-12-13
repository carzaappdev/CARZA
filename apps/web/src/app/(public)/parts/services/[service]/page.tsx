import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon, MapPinIcon } from 'lucide-react';
import { searchServiceShops } from '@carza/db';
import { SERVICE_CATEGORIES } from '@carza/shared';
import { ZipPicker } from '@/components/events/zip-picker';
import { EmptyState } from '@/components/feedback/empty-state';
import { TabLink, TabRow } from '@/components/layout/tab-row';
import { ShopCard } from '@/components/services/shop-card';
import { nearWhere, type NearParams } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

type Props = {
  params: Promise<{ service: string }>;
  searchParams: Promise<NearParams & Record<'r' | 'page', string | string[] | undefined>>;
};

const RADII = [10, 25, 50, 100] as const;
const DEFAULT_RADIUS = 50;
const PAGE_SIZE = 24;

const find = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug);
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: find((await params).service)?.title ?? 'Services' };
}

/**
 * Shops for one kind of service (full experience only; see lib/stage), nearest first once we know
 * where "near" is, with "Nationwide" beside the distances (Mahdy, 2026-12-12: local first, nationwide
 * as an option). Only shops CARZA has approved, and that have not paused their own listing, are ever
 * returned: an area with none says so instead of listing anyone.
 */
export default async function ServiceResultsPage({ params, searchParams }: Props) {
  const service = find((await params).service);
  if (!service) notFound();
  const query = await searchParams;
  const radius = RADII.find((r) => String(r) === one(query.r)) ?? DEFAULT_RADIUS;
  // Nationwide is searched with no place at all (the search's distance stops at 500 miles), so it is
  // listed by name, not nearest first.
  const nationwide = one(query.r) === 'all';
  const page = Math.min(Math.max(Math.trunc(Number(one(query.page))) || 1, 1), 40);
  const here = `/parts/services/${service.slug}`;

  const supabase = await createClient();
  const viewer = await getViewer();
  const where = await nearWhere(supabase, query, viewer?.id ?? null);
  const { rows, total } = await searchServiceShops(supabase, {
    p_category: service.slug,
    p_lat: nationwide ? undefined : where.origin?.lat,
    p_lng: nationwide ? undefined : where.origin?.lng,
    p_radius_miles: radius,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });

  // Keeps the chosen place when the radius or the page changes.
  const href = (next: { r?: number | 'all'; page?: number }) => {
    const q = where.query();
    const r = next.r ?? (nationwide ? 'all' : radius);
    if (r !== DEFAULT_RADIUS) q.set('r', String(r));
    if (next.page && next.page > 1) q.set('page', String(next.page));
    const s = q.toString();
    return (s ? `${here}?${s}` : here) as Route;
  };
  const more = total !== null && page * PAGE_SIZE < total;

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href="/parts/services"
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Services
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{service.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{service.subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ZipPicker
          label={where.near ? `Near ${where.near}` : 'Everywhere · set your ZIP'}
          zip={where.zip}
          path={here}
        />
        {where.origin ? (
          <TabRow aria-label="Distance" className="flex gap-1">
            {([...RADII, 'all'] as const).map((r) => (
              <TabLink
                key={r}
                href={href({ r })}
                selected={r === 'all' ? nationwide : !nationwide && r === radius}
                current="true"
                className="focus-visible:ring-ring/50 data-selected:bg-primary data-selected:text-primary-foreground data-selected:border-primary not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground not-data-selected:hover:bg-accent inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
              >
                {r === 'all' ? 'Nationwide' : `${r} mi`}
              </TabLink>
            ))}
          </TabRow>
        ) : null}
      </div>

      {rows.length ? (
        <>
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
        <EmptyState
          Icon={MapPinIcon}
          title={
            page > 1
              ? 'No more shops'
              : where.near && !nationwide
                ? `No shops within ${radius} miles of ${where.near}`
                : 'No shops listed yet'
          }
          body={
            page > 1
              ? 'That’s everyone listed for this service here.'
              : where.near && !nationwide
                ? 'Try a wider distance, or Nationwide. Shops appear here once CARZA has approved them.'
                : 'Carza doesn’t have an approved shop for this service to show here yet. When shops join, the ones near you will appear on this screen.'
          }
        />
      )}
    </div>
  );
}
