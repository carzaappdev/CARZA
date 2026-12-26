import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { ArrowLeftIcon, WrenchIcon } from 'lucide-react';
import { getRecentBuilds } from '@carza/db';
import { carTitle } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { CarThumb } from '@/components/garage/car-thumb';
import { LOOK_AROUND_HREF } from '@/components/landing/landing';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Builds' };

/** Builds (full experience only; see lib/stage): the newest cars in members' garages. */
export default async function BuildsPage() {
  const builds = await getRecentBuilds(await createClient());
  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 px-4 py-5 sm:border-x">
      {/* Builds has no tab of its own: it is reached from Community, so it leads back to the feed. */}
      <Link
        href={LOOK_AROUND_HREF}
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground mb-4 flex w-fit items-center gap-1.5 rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Community
      </Link>
      <h1 className="font-display text-2xl font-bold tracking-tight">Builds</h1>
      <p className="text-muted-foreground mt-1 mb-5 text-sm">
        The newest cars in members’ garages.
      </p>
      {builds.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {builds.map((car) => (
            <li key={car.id}>
              <Link
                href={`/garage/${car.id}` as Route}
                className="bg-card focus-visible:ring-ring/50 flex h-full flex-col overflow-hidden rounded-2xl border outline-none focus-visible:ring-[3px]"
              >
                <CarThumb
                  path={car.photoPath}
                  frame={car.coverFrame}
                  className="aspect-video w-full rounded-none"
                />
                <span className="flex flex-col gap-0.5 px-4 py-3">
                  <span className="leading-snug font-semibold">{carTitle(car)}</span>
                  <span className="text-muted-foreground text-sm">
                    {car.owner.display_name} ·{' '}
                    {car.modCount
                      ? `${car.modCount} ${car.modCount === 1 ? 'mod' : 'mods'}`
                      : 'Stock'}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          Icon={WrenchIcon}
          title="No builds yet"
          body="Cars that members add to their garage will show up here."
        />
      )}
    </div>
  );
}
