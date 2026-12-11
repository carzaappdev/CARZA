import type { Route } from 'next';
import Link from 'next/link';
import { StarIcon } from 'lucide-react';
import type { GarageCar } from '@carza/db';
import { carTitle } from '@carza/shared';
import { CarThumb } from '@/components/garage/car-thumb';
import { cn } from '@/lib/utils';

/**
 * The vehicle this parts search is for, with a way to look at another garage car or all vehicles.
 * `path` is the Parts screen to stay on while switching.
 */
export function SelectedVehicle({
  path,
  garage,
  primary,
  car,
  signedIn,
}: {
  path: string;
  garage: GarageCar[];
  primary: GarageCar | null;
  car: GarageCar | null;
  signedIn: boolean;
}) {
  // 36px tall like the pill it replaces; a nickname too long for the card wraps inside its button.
  const chip = (on: boolean) =>
    cn(
      'focus-visible:ring-ring/50 max-w-full rounded-[18px] border px-3.5 py-1.75 text-sm font-medium break-words outline-none focus-visible:ring-[3px]',
      on
        ? 'bg-primary text-primary-foreground border-primary'
        : 'text-muted-foreground hover:text-foreground',
    );
  const href = (id: string) => (id === primary?.id ? path : `${path}?car=${id}`) as Route;

  return (
    <section
      aria-labelledby="selected-vehicle"
      className="bg-card flex flex-col gap-3 rounded-3xl border p-4"
    >
      <h2
        id="selected-vehicle"
        className="text-muted-foreground text-[11px] font-bold tracking-[0.12em] uppercase"
      >
        Selected vehicle
      </h2>
      {car ? (
        <div className="flex items-center gap-3">
          <CarThumb
            path={car.photoPath}
            frame={car.coverFrame}
            className="aspect-video w-24 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <p className="leading-snug font-semibold break-words">{carTitle(car)}</p>
            <p className="text-muted-foreground mt-0.5 flex items-center gap-1 text-sm">
              {car.id === primary?.id ? (
                <>
                  <StarIcon className="size-3.5 fill-current" aria-hidden /> Primary vehicle
                </>
              ) : (
                'For this search only'
              )}
            </p>
          </div>
        </div>
      ) : (
        <div>
          <p className="font-semibold">All vehicles</p>
          <p className="text-muted-foreground mt-0.5 text-sm">
            {garage.length
              ? 'Showing parts for any car. Your Primary vehicle hasn’t changed.'
              : 'Add a car to My Garage to see the parts that match it.'}
          </p>
        </div>
      )}
      {garage.length ? (
        <nav aria-label="Change vehicle" className="flex flex-wrap gap-2">
          {garage.map((c) => (
            <Link
              key={c.id}
              href={href(c.id)}
              aria-current={car?.id === c.id ? 'true' : undefined}
              className={chip(car?.id === c.id)}
            >
              {c.nickname ?? `${c.year} ${c.model}`}
            </Link>
          ))}
          <Link
            href={`${path}?car=all` as Route}
            aria-current={car ? undefined : 'true'}
            className={chip(!car)}
          >
            All vehicles
          </Link>
        </nav>
      ) : (
        <Link
          href={signedIn ? '/account/garage/new' : '/sign-in?next=/account/garage/new'}
          className="bg-primary text-primary-foreground focus-visible:ring-ring/50 inline-flex h-10 items-center self-start rounded-full px-5 text-sm font-semibold outline-none focus-visible:ring-[3px]"
        >
          Add a car
        </Link>
      )}
    </section>
  );
}
