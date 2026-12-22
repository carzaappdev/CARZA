import type { Route } from 'next';
import Link from 'next/link';
import type { GarageCar } from '@carza/db';
import { carTitle } from '@carza/shared';
import { CarThumb } from '@/components/garage/car-thumb';

/**
 * The cars on a member's profile, two across. `primaryId` marks the Primary vehicle; it is only known
 * on your own profile, because that choice is stored privately with the account.
 */
export function GarageGrid({ cars, primaryId }: { cars: GarageCar[]; primaryId: string | null }) {
  return (
    <ul className="grid grid-cols-2 gap-2.5">
      {cars.map((car) => (
        <li key={car.id}>
          <Link
            href={`/garage/${car.id}` as Route}
            className="bg-card hover:border-foreground/25 focus-visible:ring-ring/50 block h-full overflow-hidden rounded-[15px] border transition-colors outline-none focus-visible:ring-[3px]"
          >
            <CarThumb
              path={car.photoPath}
              frame={car.coverFrame}
              className="aspect-[3/2] w-full rounded-none"
            />
            <span className="block p-3">
              <span className="block text-sm leading-snug font-semibold break-words">
                {carTitle(car)}
              </span>
              <span className="text-muted-foreground mt-0.5 block text-xs">
                {car.id === primaryId ? 'Primary vehicle' : 'Garage vehicle'}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
