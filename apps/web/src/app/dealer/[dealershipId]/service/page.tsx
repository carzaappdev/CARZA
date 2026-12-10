import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getServiceShop } from '@carza/db';
import {
  SERVICE_CATEGORIES,
  meetsDealerRole,
  openingHoursRows,
  parseOpeningHours,
  timeZoneLabel,
} from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { ApplicationFacts } from '@/components/dealer/application-status';
import { PauseListingButton, ServiceListingForm } from '@/components/dealer/service-listing-form';
import { DealerHeader, SectionTitle, backTo, dealerButton } from '@/components/dealer/ui';
import { requireServiceMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Service Listing' };

const serviceTitle = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug)?.title;

/**
 * An approved shop's listing in Marketplace → Services: whether it is showing, and what it says. The
 * owner and admins edit it and can pause it; staff see it as it is. The database applies the same
 * rule to every change, and records each one.
 */
export default async function ServiceListingPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role, tools } = await requireServiceMember(dealershipId);
  const shop = await getServiceShop(await createClient(), dealership.id);
  if (!shop) notFound();
  const manages = meetsDealerRole(role, 'admin');
  const hours = parseOpeningHours(shop.opening_hours);
  const place = `${shop.city}, ${shop.region}`;

  return (
    <>
      <DealerHeader
        title="Service Listing"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle
          title={shop.paused ? 'Paused' : 'Live in Services'}
          action={
            shop.paused ? null : (
              <Link
                href={`/parts/services/shop/${shop.slug}` as Route}
                className={dealerButton('text')}
              >
                View Listing
              </Link>
            )
          }
        />
        <p className="text-muted-foreground max-w-2xl text-sm">
          {shop.paused
            ? 'Your listing is hidden from Services and nobody new can message you. The conversations you already have stay open. Nothing is lost while it is paused.'
            : `Members looking for ${shop.categories.map(serviceTitle).filter(Boolean).join(', ')} near ${place} can find your shop and message you.`}
        </p>
        {manages ? (
          <div>
            <PauseListingButton dealershipId={dealership.id} paused={shop.paused} />
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle title="What Members See" />
        {manages ? (
          <>
            <ServiceListingForm
              dealershipId={dealership.id}
              initial={{
                name: shop.name,
                categories: shop.categories,
                description: shop.description ?? '',
                phone: shop.phone ?? '',
                addressLine1: shop.address_line1 ?? '',
                addressLine2: shop.address_line2 ?? '',
                postalCode: shop.postal_code,
                hours,
              }}
              place={place}
              timeZone={timeZoneLabel(shop.timezone)}
            />
            <AccessNote className="max-w-2xl">
              Your logo, cover image and website are in{' '}
              <Link
                href={`/dealer/${dealership.id}/settings` as Route}
                className="font-semibold underline underline-offset-4"
              >
                Settings
              </Link>
              .
            </AccessNote>
          </>
        ) : (
          <div className="bg-card max-w-2xl rounded-[14px] border px-4 py-1">
            <ApplicationFacts
              facts={[
                ['Shop name', shop.name],
                ['Services', shop.categories.map(serviceTitle).filter(Boolean).join(', ')],
                ['About', shop.description],
                ['Phone', shop.phone],
                [
                  'Where',
                  [shop.address_line1, shop.address_line2, `${place} ${shop.postal_code}`]
                    .filter(Boolean)
                    .join(', '),
                ],
                [
                  'Hours',
                  hours
                    ? openingHoursRows(hours)
                        .filter((row) => row.text !== 'Closed')
                        .map((row) => `${row.label} ${row.text}`)
                        .join(' · ')
                    : null,
                ],
              ]}
            />
            <p className="text-muted-foreground border-t py-3 text-xs">
              Only the shop’s owner and admins can change the listing.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
