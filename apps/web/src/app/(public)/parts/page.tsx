import type { Metadata, Route } from 'next';
import Link from 'next/link';
import {
  ArmchairIcon,
  ArrowRightIcon,
  CarFrontIcon,
  CircleDotIcon,
  GaugeIcon,
  PlugIcon,
  SprayCanIcon,
  type LucideIcon,
} from 'lucide-react';
import { getCarzaParts, getPartPrices, getPartsForCar } from '@carza/db';
import { PART_GROUPS, partsStore, type PartGroup } from '@carza/shared';
import { CategoryTile } from '@/components/parts/category-tile';
import { SelectedVehicle } from '@/components/parts/selected-vehicle';
import { CarzaFeatured } from '@/components/parts/sold-by-carza';
import { FeaturedParts } from '@/components/parts/store';
import { partsVehicle } from '@/lib/parts';

export const metadata: Metadata = { title: 'Parts' };

const ICONS: Record<PartGroup['slug'], LucideIcon> = {
  'wheels-tires': CircleDotIcon,
  performance: GaugeIcon,
  exterior: CarFrontIcon,
  interior: ArmchairIcon,
  maintenance: SprayCanIcon,
  accessories: PlugIcon,
};

/**
 * Parts, a section of Marketplace (full experience only; see lib/stage): the front of the parts store.
 * Shows the vehicle the search is for, what Carza sells itself (first: Mahdy, 2026-12-16), a few
 * parts featured for the vehicle, and six categories to browse. The whole catalog is on All parts.
 */
export default async function PartsPage({
  searchParams,
}: {
  searchParams: Promise<{ car?: string | string[] }>;
}) {
  const { user, supabase, garage, primary, car, to } = await partsVehicle((await searchParams).car);
  // The front of the store shows a few; All parts has the rest.
  const [matched, prices, carza] = await Promise.all([
    car ? getPartsForCar(supabase, car.id, 200) : [],
    getPartPrices(supabase),
    getCarzaParts(supabase),
  ]);
  const { featured } = partsStore(matched, matched, 4);
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <h1 className="sr-only">Parts</h1>
      <h2 className="font-display text-2xl font-bold tracking-tight">Find the right parts</h2>
      <SelectedVehicle
        path="/parts"
        garage={garage}
        primary={primary}
        car={car}
        signedIn={user !== null}
      />
      <CarzaFeatured parts={[...carza.values()]} to={to} />
      {car && featured.length ? (
        <FeaturedParts
          car={car}
          parts={featured}
          prices={prices}
          to={to}
          seeAll={to('/parts/all')}
        />
      ) : null}
      <h2 className="font-display text-xl font-bold tracking-tight">Browse by category</h2>
      <ul className="grid grid-cols-2 gap-3">
        {PART_GROUPS.map((group) => (
          <li key={group.slug}>
            <CategoryTile
              href={to(`/parts/c/${group.slug}`)}
              Icon={ICONS[group.slug]}
              title={group.title}
              subtitle={group.subtitle}
            />
          </li>
        ))}
      </ul>
      <Link
        href={to('/parts/all') as Route}
        className="focus-visible:ring-ring/50 flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        Browse all parts <ArrowRightIcon className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
