import type { Metadata } from 'next';
import Link from 'next/link';
import { getMyListings } from '@carza/db';
import { LIMITS, countsAsListed } from '@carza/shared';
import { PageHeader } from '@/components/layout/page-header';
import { SellCarForm } from '@/components/listings/sell-car-form';
import { SellerNote } from '@/components/listings/seller-note';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { homeZip } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = { title: 'Sell your car' };

/**
 * Sell your car: the car's details, price and place. It is saved as a draft; its photos come next,
 * on its own page, and then it goes on sale. A member who can't add a car right now is told why
 * instead of being shown a form the database would refuse.
 */
export default async function SellYourCarPage() {
  const user = await requireUser('/account/listings/new');
  const supabase = await createClient();
  const [viewer, listings, catalog, zip] = await Promise.all([
    getViewer(),
    getMyListings(supabase, user.id),
    getCatalog(),
    homeZip(supabase, user.id),
  ]);
  const verified = viewer?.badge != null;
  const full = listings.filter((l) => countsAsListed(l.status)).length >= LIMITS.privateListingsMax;

  return (
    <>
      <PageHeader
        title="Sell your car"
        description="Add the details and a price. Photos come next."
      />
      {verified && !full ? (
        <SellCarForm mode="add" catalog={catalog} initial={{ postalCode: zip ?? '' }} />
      ) : (
        <>
          <SellerNote verified={verified} full={full} />
          <Button asChild variant="outline" className="self-start">
            <Link href={full ? '/account/listings' : '/search'}>
              {full ? 'Your listings' : 'Back to the Marketplace'}
            </Link>
          </Button>
        </>
      )}
    </>
  );
}
