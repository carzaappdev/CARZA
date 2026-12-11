import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDealershipSettings } from '@carza/db';
import { parseOpeningHours, timeZoneLabel } from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { DealershipImage, SettingsForm } from '@/components/dealer/settings-form';
import { DealerHeader, SectionTitle, backTo, dealerButton } from '@/components/dealer/ui';
import { requireBusinessMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Settings' };

/**
 * Settings. For a dealership: the details buyers see (contact, address, opening hours, logo and cover
 * image). For a business that only runs a shop: its logo, cover image and website (which its listing
 * shows) and its own contact details (which only CARZA sees; the listing has its own). For the owner
 * and admins only: staff get a 404, and the database refuses their edits too. Every change is recorded
 * in the business's activity with the old and new values.
 */
export default async function BusinessSettingsPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role, kinds, tools } = await requireBusinessMember(dealershipId, 'admin');
  const details = await getDealershipSettings(await createClient(), dealership.id);
  if (!details) notFound();
  // No dealership page: what is here is the business's own, and its shop is the public face: its
  // service listing, or (for a business that only sells parts) its parts shop page.
  const shopOnly = kinds.dealer !== 'verified';
  const audience = shopOnly ? 'Members' : 'Buyers';
  const face =
    kinds.service === 'verified'
      ? {
          view: 'View Listing',
          page: `/parts/services/shop/${details.slug}`,
          tools: `/dealer/${dealership.id}/service`,
          name: 'your listing',
        }
      : {
          view: 'View Shop Page',
          page: `/parts/shop/${details.slug}`,
          tools: `/dealer/${dealership.id}/parts`,
          name: 'your shop page',
        };

  const websiteNote = !details.website
    ? `${audience} see your website link once CARZA has checked it.`
    : details.website_reviewed_at
      ? `Checked by CARZA and shown to ${audience.toLowerCase()}. A new address is hidden again until it is checked.`
      : `Waiting for CARZA to check this link. ${audience} don’t see it yet.`;
  return (
    <>
      <DealerHeader
        title={shopOnly ? 'Business Settings' : 'Dealership Settings'}
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Photos"
          action={
            <Link
              href={(shopOnly ? face.page : `/dealers/${details.slug}`) as Route}
              className={dealerButton('text')}
            >
              {shopOnly ? face.view : 'View Public Page'}
            </Link>
          }
        />
        <div className="grid max-w-2xl gap-5">
          <DealershipImage
            dealershipId={dealership.id}
            kind="cover"
            path={details.cover_path}
            shopOnly={shopOnly}
          />
          <DealershipImage
            dealershipId={dealership.id}
            kind="logo"
            path={details.logo_path}
            shopOnly={shopOnly}
          />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle title={shopOnly ? 'Business Details' : 'Dealership Details'} />
        {shopOnly ? (
          <AccessNote className="max-w-2xl">
            How CARZA reaches your business. Members don’t see your business phone, email or
            address: what they see is on{' '}
            <Link href={face.tools as Route} className="font-semibold underline underline-offset-4">
              {face.name}
            </Link>
            . Only the website here is shown there.
            {kinds.parts === 'verified'
              ? ' Every price you set links to this website: a new address hides your prices until CARZA has checked it and your links are on it.'
              : ''}
          </AccessNote>
        ) : null}
        <SettingsForm
          dealershipId={dealership.id}
          shopOnly={shopOnly}
          initial={{
            name: details.name,
            description: details.description ?? '',
            phone: details.phone ?? '',
            email: details.email ?? '',
            website: details.website ?? '',
            addressLine1: details.address_line1,
            addressLine2: details.address_line2 ?? '',
            postalCode: details.postal_code,
            hours: parseOpeningHours(details.opening_hours),
          }}
          place={`${details.city}, ${details.region}`}
          timeZone={timeZoneLabel(details.timezone)}
          websiteNote={websiteNote}
        />
      </section>
    </>
  );
}
