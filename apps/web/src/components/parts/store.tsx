import type { Route } from 'next';
import Link from 'next/link';
import { ArrowLeftIcon } from 'lucide-react';
import {
  getAllParts,
  getCarzaParts,
  getPartPrices,
  getPartsForCar,
  type GarageCar,
} from '@carza/db';
import { partsStore } from '@carza/shared';
import { partsVehicle } from '@/lib/parts';
import {
  PartGrid,
  PartsNote,
  type PartPrices,
  type ShelfPart,
  type SoldByCarza,
} from './part-list';
import { SelectedVehicle } from './selected-vehicle';

const carName = (car: GarageCar) => `${car.year} ${car.make} ${car.model}`;

/**
 * The row at the top of the store: parts listed for the chosen car (the Primary vehicle from My Garage
 * unless another was picked). `seeAll` links on to the whole store.
 */
export function FeaturedParts({
  car,
  parts,
  prices,
  carza,
  to,
  seeAll,
}: {
  car: GarageCar;
  parts: ShelfPart[];
  prices?: PartPrices;
  carza?: SoldByCarza;
  /** Where a card leads (see PartGrid). */
  to?: (path: string) => Route;
  seeAll?: Route;
}) {
  return (
    <section aria-labelledby="featured-parts" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2
          id="featured-parts"
          className="font-display min-w-0 text-xl font-bold tracking-tight break-words"
        >
          Featured for your {carName(car)}
        </h2>
        {seeAll ? (
          <Link
            href={seeAll}
            className="focus-visible:ring-ring/50 shrink-0 rounded-full text-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
          >
            See all
          </Link>
        ) : null}
      </div>
      {parts.length ? (
        <PartGrid parts={parts} prices={prices} carza={carza} to={to} />
      ) : (
        <p className="text-muted-foreground text-sm">
          Nothing is listed for the {car.make} {car.model} yet. The shelves show what fits any car
          and what is listed for other models.
        </p>
      )}
    </section>
  );
}

/**
 * All parts, laid out like a store (full experience only; see lib/stage): what is featured for the
 * chosen car first, then the whole catalog on a shelf per category. A part shows a price only where
 * there is one: an approved parts business's own, or Carza's for what Carza sells itself. The page
 * says which is which.
 */
export async function PartsStore({ pick }: { pick: string | string[] | undefined }) {
  const { user, supabase, garage, primary, car, to } = await partsVehicle(pick);
  const [catalog, matched, prices, carza] = await Promise.all([
    getAllParts(supabase),
    car ? getPartsForCar(supabase, car.id, 200) : [],
    getPartPrices(supabase),
    getCarzaParts(supabase),
  ]);
  const { featured, shelves } = partsStore(catalog, matched);
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 px-4 py-4">
      <Link
        href={to('/parts') as Route}
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Parts
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">All parts</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {catalog.length} {catalog.length === 1 ? 'part' : 'parts'}
          {car ? `, starting with the ones for your ${carName(car)}` : ' for all vehicles'}
        </p>
      </div>
      <SelectedVehicle
        path="/parts/all"
        garage={garage}
        primary={primary}
        car={car}
        signedIn={user !== null}
      />
      {car ? (
        <FeaturedParts car={car} parts={featured} prices={prices} carza={carza} to={to} />
      ) : null}
      <nav aria-label="Shelves" className="flex flex-wrap gap-2">
        {shelves.map(({ group }) => (
          <a
            key={group.slug}
            href={`#shelf-${group.slug}`}
            className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground rounded-full border px-3.5 py-1.75 text-sm font-medium outline-none focus-visible:ring-[3px]"
          >
            {group.title}
          </a>
        ))}
      </nav>
      {shelves.map(({ group, parts }) => (
        <section
          key={group.slug}
          aria-labelledby={`shelf-${group.slug}`}
          className="flex scroll-mt-20 flex-col gap-3"
        >
          <div>
            <h2
              id={`shelf-${group.slug}`}
              className="font-display scroll-mt-20 text-xl font-bold tracking-tight"
            >
              {group.title}
            </h2>
            <p className="text-muted-foreground mt-0.5 text-sm">{group.subtitle}</p>
          </div>
          <PartGrid parts={parts} prices={prices} carza={carza} to={to} />
        </section>
      ))}
      <PartsNote />
    </div>
  );
}
