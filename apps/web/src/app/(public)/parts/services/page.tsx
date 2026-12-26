import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { searchServiceShops } from '@carza/db';
import { DEFAULT_SEARCH_RADIUS_MILES, SERVICE_CATEGORIES } from '@carza/shared';
import { ServiceArt } from '@/components/services/service-art';
import { ShopCard } from '@/components/services/shop-card';
import { nearWhere } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'Services' };

/** How many shops are featured under the services. Each service's own page lists all of its shops. */
const SHOPS_SHOWN = 6;

/**
 * Services, a section of Marketplace (full experience only; see lib/stage): the six kinds of service,
 * each with its drawing, and under them the shops CARZA features (Mahdy, 2026-12-13). Which shops is
 * Claude's reading: the nearest to the viewer first and, as for cars, where none is near them, shops
 * everywhere with a line saying so. "Near" is what it is on a service's own page (`nearWhere`).
 */
export default async function ServicesPage() {
  const supabase = await createClient();
  const viewer = await getViewer();
  const where = await nearWhere(supabase, {}, viewer?.id ?? null);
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

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <h1 className="sr-only">Services</h1>
      <h2 className="font-display text-2xl font-bold tracking-tight">Find the right service.</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {SERVICE_CATEGORIES.map((service) => (
          <li key={service.slug}>
            <Link
              href={`/parts/services/${service.slug}` as Route}
              className="bg-card hover:border-foreground/30 focus-visible:ring-ring/50 flex h-full flex-col rounded-3xl border p-3 outline-none focus-visible:ring-[3px]"
            >
              <ServiceArt
                service={service.slug}
                className="bg-muted aspect-[5/3] w-full rounded-2xl"
              />
              <span className="mt-3 px-1 leading-tight font-semibold">{service.title}</span>
              <span className="text-muted-foreground mt-1 px-1 pb-1 text-xs leading-snug">
                {service.subtitle}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {rows.length > 0 && (
        <section aria-labelledby="shops" className="flex flex-col gap-3">
          <h2 id="shops" className="font-display text-xl font-bold tracking-tight">
            {local ? `Featured near ${where.near ?? 'you'}` : 'Featured shops'}
          </h2>
          {noneNear && (
            <p role="status" className="bg-muted rounded-lg px-4 py-3 text-sm">
              No shops within {DEFAULT_SEARCH_RADIUS_MILES} miles of {where.near ?? 'you'} yet.
              Showing shops everywhere.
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
            <p className="text-muted-foreground text-sm">More shops under each service above.</p>
          )}
        </section>
      )}
    </div>
  );
}
