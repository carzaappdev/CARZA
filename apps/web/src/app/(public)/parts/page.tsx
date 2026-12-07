import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { CarFrontIcon, WrenchIcon } from 'lucide-react';
import { getAllParts, getGarage, getPartsForCar, type MatchedPart } from '@carza/db';
import { PART_CATEGORY_LABELS, primaryCar } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Parts & Services' };

const FIT_LABEL: Record<MatchedPart['fit'], string> = {
  model: 'Listed for this model',
  make: 'Listed for this make',
  universal: 'Fits any car',
};

/**
 * Parts & Services (full experience only; see lib/stage). Opens on the signed-in person's Primary
 * vehicle and lists catalog parts matched to it by make, model and year. Picking another car, or all
 * vehicles, only changes this page (?car=…); it never changes the garage. Services aren't built yet.
 */
export default async function PartsPage({
  searchParams,
}: {
  searchParams: Promise<{ car?: string | string[] }>;
}) {
  const user = await getUser();
  const supabase = await createClient();
  const garage = user ? await getGarage(supabase, user.id) : [];
  const { car: pick } = await searchParams;
  // Opens on the Primary vehicle. A pick here is only ever a car from this person's own garage, lasts for
  // this visit (it lives in the URL), and never changes which car is Primary.
  const primary = primaryCar(garage, user?.user_metadata.primary_car_id);
  const car = pick === 'all' ? null : (garage.find((c) => c.id === pick) ?? primary);
  const parts = car
    ? await getPartsForCar(supabase, car.id)
    : (await getAllParts(supabase)).map((p) => ({ ...p, fit: null, installed: false }));

  const chip = (active: boolean) =>
    cn(
      'focus-visible:ring-ring/50 inline-flex h-9 shrink-0 items-center rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-[3px]',
      active
        ? 'bg-foreground text-background border-foreground'
        : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <header className="border-b px-4 py-4">
        <h1 className="sr-only">Parts &amp; Services</h1>
        <p className="text-muted-foreground text-sm">
          {car
            ? `Parts matched to your ${car.year} ${car.make} ${car.model}.`
            : 'Every part in the Carza catalog.'}
        </p>
      </header>

      {garage.length ? (
        <nav aria-label="Vehicle" className="flex gap-2 overflow-x-auto border-b px-4 py-3">
          {garage.map((c) => (
            <Link
              key={c.id}
              href={`/parts?car=${c.id}` as Route}
              aria-current={car?.id === c.id ? 'true' : undefined}
              className={chip(car?.id === c.id)}
            >
              {c.nickname ?? `${c.year} ${c.make} ${c.model}`}
              {c.id === primary?.id ? ' · Primary' : ''}
            </Link>
          ))}
          <Link
            href={'/parts?car=all' as Route}
            aria-current={car ? undefined : 'true'}
            className={chip(!car)}
          >
            All vehicles
          </Link>
        </nav>
      ) : (
        <div className="flex items-center gap-3 border-b px-4 py-4">
          <CarFrontIcon className="text-muted-foreground size-5 shrink-0" aria-hidden />
          <p className="text-muted-foreground flex-1 text-sm">
            Add a car to your garage to see the parts that match it.
          </p>
          <Button asChild size="sm" className="rounded-full">
            <Link href={user ? '/account/garage/new' : '/sign-in?next=/account/garage/new'}>
              Add a car
            </Link>
          </Button>
        </div>
      )}

      {parts.length ? (
        <ul>
          {parts.map((part) => (
            <li key={part.id} className="flex flex-col gap-1 border-b px-4 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">
                  {part.brand} {part.name}
                </h2>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {PART_CATEGORY_LABELS[part.category]}
                </span>
              </div>
              <p className="text-muted-foreground text-sm">{part.blurb}</p>
              {part.fit ? (
                <p className="text-xs font-medium">
                  {FIT_LABEL[part.fit]}
                  {part.installed ? ' · On your build' : ''}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="p-4">
          <EmptyState
            Icon={WrenchIcon}
            title="No parts to show yet"
            body="The parts catalog is still small. More parts are on the way."
          />
        </div>
      )}

      <p className="text-muted-foreground border-b px-4 py-4 text-xs leading-relaxed">
        Matches come from Carza’s own list by make, model and year. They are not a verified fitment
        check: confirm the part number for your exact trim before you buy. Carza doesn’t sell parts.
      </p>

      <section className="px-4 py-6">
        <h2 className="font-display text-lg font-bold">Services</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Finding shops and service providers isn’t available yet.
        </p>
      </section>
    </div>
  );
}
