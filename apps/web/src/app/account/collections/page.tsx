import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BadgeCheckIcon, LayersIcon, PlusIcon } from 'lucide-react';
import { getCollections } from '@carza/db';
import { COLLECTIONS_MAX } from '@carza/shared';
import { CollectionCards } from '@/components/collections/collection-card';
import { CollectionDialog } from '@/components/collections/collection-dialog';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'Collections' };

/** An approved Creator's own collections: what My Garage is for everyone else. */
export default async function CollectionsPage() {
  // Switched off for launch: the proxy already answers 404 there, and so does the page itself.
  if (!FULL_EXPERIENCE) notFound();
  const user = await requireUser('/account/collections');
  const viewer = await getViewer();

  if (!viewer?.isCreator) {
    return (
      <EmptyState
        Icon={BadgeCheckIcon}
        title="Collections are for Carza Creators"
        body="Creators are approved by Carza. Your own cars live in My Garage."
        action={
          <Button asChild className="rounded-full">
            <Link href="/account/garage">Go to My Garage</Link>
          </Button>
        }
      />
    );
  }

  const collections = await getCollections(await createClient(), user.id);
  const newCollection = (label: string) => (
    <CollectionDialog>
      <Button className="rounded-full">
        <PlusIcon /> {label}
      </Button>
    </CollectionDialog>
  );

  return (
    <>
      <PageHeader
        title="Collections"
        description="Your curated vehicles, shown on your public Creator profile."
        action={
          collections.length && collections.length < COLLECTIONS_MAX
            ? newCollection('New collection')
            : undefined
        }
      />
      {collections.length ? (
        <CollectionCards collections={collections} />
      ) : (
        <EmptyState
          Icon={LayersIcon}
          title="No collections yet"
          body="Name your first collection, then add its vehicles with photos from each angle."
          action={newCollection('Create your first collection')}
        />
      )}
      {viewer.username ? (
        <Link
          href={`/u/${viewer.username}` as Route}
          className="focus-visible:ring-ring/50 self-center rounded-md px-2 py-1 text-sm font-semibold outline-none hover:underline focus-visible:ring-[3px]"
        >
          View your public profile
        </Link>
      ) : null}
    </>
  );
}
