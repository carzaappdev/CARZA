import type { Route } from 'next';
import Link from 'next/link';
import { ArrowLeftIcon } from 'lucide-react';
import { getAllParts, getCarzaParts, getPartPrices, getPartsForCar } from '@carza/db';
import type { PartCategory } from '@carza/shared';
import { partsVehicle } from '@/lib/parts';
import { PartList } from './part-list';
import { SelectedVehicle } from './selected-vehicle';

/**
 * One category's shelf: the parts in `categories` for the selected vehicle, best fit first, or for all
 * vehicles. (The whole catalog is the store, in ./store.)
 */
export async function PartsResults({
  path,
  title,
  categories,
  pick,
}: {
  path: string;
  title: string;
  categories: readonly PartCategory[];
  pick: string | string[] | undefined;
}) {
  const { user, supabase, garage, primary, car, to } = await partsVehicle(pick);
  const [all, prices, carza] = await Promise.all([
    car ? getPartsForCar(supabase, car.id, 200) : getAllParts(supabase),
    getPartPrices(supabase),
    getCarzaParts(supabase),
  ]);
  const parts = all.filter((p) => categories.includes(p.category));
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href={to('/parts') as Route}
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Parts
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {parts.length} {parts.length === 1 ? 'part' : 'parts'}
          {car ? ` for your ${car.year} ${car.make} ${car.model}` : ' for all vehicles'}
        </p>
      </div>
      <SelectedVehicle
        path={path}
        garage={garage}
        primary={primary}
        car={car}
        signedIn={user !== null}
      />
      <PartList
        parts={parts}
        prices={prices}
        carza={carza}
        to={to}
        empty={
          car
            ? `Nothing in this category is listed for the ${car.make} ${car.model} yet. Try All vehicles.`
            : 'The catalog has nothing in this category yet.'
        }
      />
    </div>
  );
}
