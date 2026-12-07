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
import { PART_GROUPS, type PartGroup } from '@carza/shared';
import { CategoryTile } from '@/components/parts/category-tile';
import { PartsSwitch } from '@/components/parts/parts-switch';
import { SelectedVehicle } from '@/components/parts/selected-vehicle';
import { partsVehicle } from '@/lib/parts';

export const metadata: Metadata = { title: 'Parts & Services' };

const ICONS: Record<PartGroup['slug'], LucideIcon> = {
  'wheels-tires': CircleDotIcon,
  performance: GaugeIcon,
  exterior: CarFrontIcon,
  interior: ArmchairIcon,
  maintenance: SprayCanIcon,
  accessories: PlugIcon,
};

/**
 * Parts & Services (full experience only; see lib/stage): the Parts side. Shows the vehicle the search
 * is for and six categories to browse. The parts themselves are on the category and Browse all screens.
 */
export default async function PartsPage({
  searchParams,
}: {
  searchParams: Promise<{ car?: string | string[] }>;
}) {
  const { user, garage, primary, car, to } = await partsVehicle((await searchParams).car);
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <h1 className="sr-only">Parts &amp; Services</h1>
      <PartsSwitch active="parts" />
      <h2 className="font-display text-2xl font-bold tracking-tight">Find the right parts</h2>
      <SelectedVehicle
        path="/parts"
        garage={garage}
        primary={primary}
        car={car}
        signedIn={user !== null}
      />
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
