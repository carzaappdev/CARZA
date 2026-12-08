import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import {
  BadgeCheckIcon,
  CarFrontIcon,
  ClockIcon,
  GlobeIcon,
  MapPinIcon,
  PhoneIcon,
} from 'lucide-react';
import { getDealershipBySlug, getDealershipListings, getSavedListingIds } from '@carza/db';
import { openStatus, openingHoursRows, parseOpeningHours, timeZoneAbbr } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { ListingCard } from '@/components/listings/listing-card';
import { getUser } from '@/lib/auth';
import { dealershipImageUrl } from '@/lib/dealership-image';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) =>
  /^[a-z0-9-]{1,80}$/.test(slug) ? getDealershipBySlug(await createClient(), slug) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const dealer = await load((await params).slug);
  return dealer
    ? { title: dealer.name, description: `Cars for sale at ${dealer.name} in ${dealer.city}.` }
    : { title: 'Dealer' };
}

/** A dealership's public page: who they are, how to reach them, and the cars they have for sale. */
export default async function DealerPage({ params }: Props) {
  const dealer = await load((await params).slug);
  if (!dealer) notFound();
  const supabase = await createClient();
  const [user, listings] = await Promise.all([
    getUser(),
    getDealershipListings(supabase, dealer.id, { activeOnly: true }),
  ]);
  const saved = user
    ? await getSavedListingIds(
        supabase,
        listings.map((l) => l.listing_id),
      )
    : new Set<string>();
  const verified = dealer.verification_status === 'verified';
  const hours = parseOpeningHours(dealer.opening_hours);
  const status = hours ? openStatus(hours, dealer.timezone) : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6">
      {dealer.cover_path ? (
        <div className="bg-muted relative aspect-[16/6] max-h-80 w-full overflow-hidden rounded-2xl">
          <Image
            src={dealershipImageUrl(dealer.cover_path)}
            alt={`${dealer.name}`}
            fill
            priority
            sizes="(min-width: 1280px) 1232px, 100vw"
            className="object-cover"
          />
        </div>
      ) : null}
      <header className="flex flex-col gap-3">
        <h1 className="font-display flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {dealer.logo_path ? (
            <span className="bg-muted relative size-12 shrink-0 overflow-hidden rounded-xl border">
              <Image
                src={dealershipImageUrl(dealer.logo_path)}
                alt=""
                fill
                sizes="48px"
                className="object-cover"
              />
            </span>
          ) : null}
          {dealer.name}
          {verified ? (
            <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold">
              <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified dealer
            </span>
          ) : (
            <span className="bg-muted text-muted-foreground rounded-full px-2.5 py-1 text-xs font-semibold">
              Not public yet ({dealer.verification_status}). Only your team can see this page.
            </span>
          )}
        </h1>
        {dealer.description ? (
          <p className="text-muted-foreground max-w-2xl text-[15px]">{dealer.description}</p>
        ) : null}
        <ul className="flex flex-col gap-2 text-sm">
          <li className="flex items-start gap-2">
            <MapPinIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            {[
              dealer.address_line1,
              dealer.address_line2,
              `${dealer.city}, ${dealer.region} ${dealer.postal_code}`,
            ]
              .filter(Boolean)
              .join(', ')}
          </li>
          {dealer.phone ? (
            <li className="flex items-center gap-2">
              <PhoneIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <a
                href={`tel:${dealer.phone}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {dealer.phone}
              </a>
            </li>
          ) : null}
          {/* Only a normal web address, and only once Carza has checked where it goes. */}
          {dealer.website && dealer.website_reviewed_at && /^https?:\/\//i.test(dealer.website) ? (
            <li className="flex items-center gap-2">
              <GlobeIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <a
                href={dealer.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="truncate font-medium underline-offset-4 hover:underline"
              >
                {dealer.website.replace(/^https?:\/\//, '')}
              </a>
            </li>
          ) : null}
        </ul>
        {hours && status ? (
          <section
            aria-labelledby="hours"
            className="flex max-w-sm flex-col gap-2 rounded-2xl border p-4"
          >
            <h2 id="hours" className="flex items-center gap-2 text-sm font-semibold">
              <ClockIcon className="text-muted-foreground size-4" aria-hidden />
              <span className={cn(status.open && 'text-emerald-700 dark:text-emerald-400')}>
                {status.text}
              </span>
            </h2>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              {openingHoursRows(hours).map((row) => (
                <div
                  key={row.day}
                  className={cn('contents', row.day === status.today && 'font-semibold')}
                >
                  <dt>{row.label}</dt>
                  <dd className="text-right tabular-nums">{row.text}</dd>
                </div>
              ))}
            </dl>
            <p className="text-muted-foreground text-xs">
              Dealership’s local time ({timeZoneAbbr(dealer.timezone)}).
            </p>
          </section>
        ) : null}
      </header>

      <section aria-labelledby="inventory" className="flex flex-col gap-4">
        <h2 id="inventory" className="font-display text-lg font-bold">
          {listings.length
            ? `${listings.length} ${listings.length === 1 ? 'car' : 'cars'} for sale`
            : 'Cars for sale'}
        </h2>
        {listings.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {listings.map((listing) => (
              <li key={listing.listing_id} className="flex">
                <ListingCard
                  listing={listing}
                  saved={saved.has(listing.listing_id)}
                  signedIn={user !== null}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            Icon={CarFrontIcon}
            title="Nothing for sale right now"
            body="This dealer has no cars listed at the moment."
          />
        )}
      </section>
    </div>
  );
}
