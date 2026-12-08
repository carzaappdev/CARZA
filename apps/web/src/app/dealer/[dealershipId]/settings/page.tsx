import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDealershipSettings } from '@carza/db';
import { parseOpeningHours, timeZoneLabel } from '@carza/shared';
import { DealershipImage, SettingsForm } from '@/components/dealer/settings-form';
import { DealerHeader, SectionTitle, backTo, dealerButton } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealership Settings' };

/**
 * Dealership Settings: the details buyers see (contact, address, opening hours, logo and cover image).
 * For the owner and admins only: staff get a 404, and the database refuses their edits too. Every
 * change is recorded in the dealership's activity with the old and new values.
 */
export default async function DealerSettingsPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId, 'admin');
  const details = await getDealershipSettings(await createClient(), dealership.id);
  if (!details) notFound();

  const websiteNote = !details.website
    ? 'Buyers see your website link once CARZA has checked it.'
    : details.website_reviewed_at
      ? 'Checked by CARZA and shown to buyers. A new address is hidden again until it is checked.'
      : 'Waiting for CARZA to check this link. Buyers don’t see it yet.';
  return (
    <>
      <DealerHeader
        title="Dealership Settings"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Photos"
          action={
            <Link href={`/dealers/${details.slug}` as Route} className={dealerButton('text')}>
              View Public Page
            </Link>
          }
        />
        <div className="grid max-w-2xl gap-5">
          <DealershipImage dealershipId={dealership.id} kind="cover" path={details.cover_path} />
          <DealershipImage dealershipId={dealership.id} kind="logo" path={details.logo_path} />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle title="Dealership Details" />
        <SettingsForm
          dealershipId={dealership.id}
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
