import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { ChevronLeftIcon, PencilIcon } from 'lucide-react';
import { getCollection, getCollectionOwnerValues } from '@carza/db';
import { countLabel, formatCollectionValue, twoDigits } from '@carza/shared';
import { CollectionDialog } from '@/components/collections/collection-dialog';
import { CollectionShowcase } from '@/components/collections/collection-showcase';
import { ShareButton } from '@/components/listings/share-button';
import { Button } from '@/components/ui/button';
import { getUser, isAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { publicStorageUrl } from '@/lib/storage';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ id: string }> };

const overline = 'text-muted-foreground text-[10px] font-bold tracking-[0.105em] uppercase';

// Collections are switched off for launch. The proxy already answers 404 for this route there; finding
// nothing here as well means that holds however a request reaches the page.
const loadCollection = cache(async (id: string) => {
  if (!FULL_EXPERIENCE || !z.guid().safeParse(id).success) return null;
  return getCollection(await createClient(), id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const collection = await loadCollection((await params).id);
  if (!collection) return { title: 'Collection not found' };
  const cover = collection.vehicles[0]?.photos.front;
  return {
    title: `${collection.name} · @${collection.owner.username}`,
    description:
      collection.description ?? `A collection by ${collection.owner.display_name} on Carza.`,
    openGraph: cover ? { images: [{ url: publicStorageUrl('post-photos', cover) }] } : undefined,
  };
}

export default async function CollectionPage({ params }: Props) {
  const collection = await loadCollection((await params).id);
  if (!collection) notFound();

  const user = await getUser();
  const profilePath = `/u/${collection.owner.username}` as Route;
  // Only the owner can read back the values they entered, shared or not.
  const ownerValues =
    user?.id === collection.owner.id
      ? await getCollectionOwnerValues(await createClient(), collection.id)
      : null;
  // Carza's admins attach and publish a vehicle's 3D model here. The server checks again on each action.
  const carzaAdmin = user ? await isAdmin() : false;

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 px-4 pt-4 pb-10 sm:border-x">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={profilePath}
          className="focus-visible:ring-ring/50 inline-flex min-w-0 items-center gap-1.5 rounded-md py-1.5 text-sm font-semibold outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{collection.owner.display_name}</span>
        </Link>
        <div className="flex shrink-0 gap-2">
          {ownerValues ? (
            <CollectionDialog
              collection={{
                id: collection.id,
                name: collection.name,
                description: collection.description,
                valueUsd: ownerValues.valueUsd,
                showValue: ownerValues.showValue,
              }}
              afterDelete={profilePath}
            >
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Edit collection"
                className="size-10 rounded-full"
              >
                <PencilIcon />
              </Button>
            </CollectionDialog>
          ) : null}
          <ShareButton
            title={`${collection.name} · Carza`}
            label="Share collection"
            iconOnly
            className="size-10 rounded-full"
          />
        </div>
      </div>

      <div className="my-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className={overline}>
            Collection {twoDigits(collection.number)} ·{' '}
            {countLabel(collection.vehicles.length, 'vehicle')}
          </p>
          <h1 className="font-display mt-1.5 text-[25px] leading-[1.13] font-bold tracking-tight break-words">
            {collection.name}
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm break-words">
            {collection.description ?? 'A curated automotive collection.'}
          </p>
        </div>
        {collection.publicValue ? (
          <div className="max-w-[50%] shrink-0 text-right">
            <p className={overline}>Collection value</p>
            <p className="text-[17px] font-bold tracking-tight whitespace-nowrap">
              {formatCollectionValue(collection.publicValue)}
            </p>
            <p className="text-muted-foreground text-[10px]">Owner-entered</p>
          </div>
        ) : null}
      </div>

      <CollectionShowcase
        collectionId={collection.id}
        ownerId={collection.owner.id}
        vehicles={collection.vehicles}
        ownerValues={ownerValues?.vehicles}
        carzaAdmin={carzaAdmin}
      />
    </div>
  );
}
