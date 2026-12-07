import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRightIcon, LayersIcon } from 'lucide-react';
import type { CollectionSummary } from '@carza/db';
import { countLabel, formatCollectionValue, twoDigits } from '@carza/shared';
import { publicStorageUrl } from '@/lib/storage';

/**
 * One collection on a Creator's profile: its lead photo and name, and its value only when the Creator
 * shares one. `number` is its place among that Creator's collections, from 1.
 */
export function CollectionCard({
  collection,
  number,
}: {
  collection: CollectionSummary;
  number: number;
}) {
  const { vehicleCount, publicValue } = collection;
  return (
    <Link
      href={`/collections/${collection.id}` as Route}
      className="bg-card hover:border-foreground/25 focus-visible:ring-ring/50 block overflow-hidden rounded-[18px] border transition-colors outline-none focus-visible:ring-[3px]"
    >
      {/* The photo band stays dark in both themes, so the text on it is always white. */}
      <div className="relative h-[204px] overflow-hidden bg-gradient-to-br from-neutral-700 to-neutral-950 max-[340px]:h-[177px]">
        {collection.coverPath ? (
          <Image
            src={publicStorageUrl('post-photos', collection.coverPath)}
            alt=""
            fill
            // The first card is the biggest thing on a Creator's profile: load it straight away.
            priority={number === 1}
            sizes="(min-width: 640px) 608px, 100vw"
            className="object-cover"
          />
        ) : (
          <LayersIcon className="absolute inset-0 m-auto size-8 text-white/45" aria-hidden />
        )}
        <span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/75 to-transparent to-60%"
        />
        <span className="absolute top-3.5 left-4 z-10 rounded-full border border-white/15 bg-black/60 px-2.5 py-1.5 text-[9px] leading-none font-bold tracking-[0.09em] text-white">
          COLLECTION {twoDigits(number)}
        </span>
        <div className="absolute inset-x-4 bottom-3.5 z-10 flex items-end justify-between gap-2 text-white">
          <div className="min-w-0">
            <h3 className="font-display text-[23px] leading-[1.15] font-bold tracking-tight break-words max-[340px]:text-[19px]">
              {collection.name}
            </h3>
            <p className="mt-1 text-xs text-neutral-200">
              {countLabel(vehicleCount, 'vehicle')} ·{' '}
              {vehicleCount ? 'View collection' : 'Awaiting vehicles'}
            </p>
          </div>
          <ArrowRightIcon className="size-5 shrink-0" aria-hidden />
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-col gap-px">
          <span className="text-muted-foreground text-[9px] font-bold tracking-[0.08em]">
            {publicValue ? 'OWNER-ENTERED VALUE' : 'CURATED COLLECTION'}
          </span>
          <span className="text-sm font-semibold">
            {publicValue ? formatCollectionValue(publicValue) : 'Explore the collection'}
          </span>
        </div>
        <ArrowRightIcon className="size-[18px] shrink-0" aria-hidden />
      </div>
    </Link>
  );
}

/** A Creator's collections, in the order they were made. */
export function CollectionCards({ collections }: { collections: CollectionSummary[] }) {
  return (
    <ul className="grid gap-3">
      {collections.map((collection, i) => (
        <li key={collection.id}>
          <CollectionCard collection={collection} number={i + 1} />
        </li>
      ))}
    </ul>
  );
}
