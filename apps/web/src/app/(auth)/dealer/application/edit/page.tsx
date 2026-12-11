import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getDealerApplication } from '@carza/db';
import { AccessKicker, AccessNote } from '@/components/dealer/access';
import { DealerApplicationForm } from '@/components/dealer/application-form';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Update application' };

/**
 * Corrects an application that is still open (waiting for Carza, or sent back for more information).
 * RLS returns the application only to the dealership's owner; the database refuses the update for
 * anyone else, and once Carza has decided.
 */
export default async function EditDealerApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  await requireUser('/dealer/application', '/dealer/login');
  const { d } = await searchParams;
  const found =
    typeof d === 'string' && /^[0-9a-f-]{36}$/.test(d)
      ? await getDealerApplication(await createClient(), d)
      : null;
  const app = found?.application;
  const open =
    found?.verification_status === 'pending' || found?.verification_status === 'needs_info';
  if (!found || !app || !open) redirect('/dealer/application');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>Carza / Dealer application</AccessKicker>
        <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
          Update your application
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          Correct anything that has changed, then send it back to CARZA for review.
        </p>
      </div>
      {app.review_message ? (
        <AccessNote>
          <strong className="block">Message from CARZA</strong>
          <span className="whitespace-pre-line">{app.review_message}</span>
        </AccessNote>
      ) : null}
      <DealerApplicationForm
        mode="edit"
        dealershipId={found.id}
        initial={{
          legalName: app.legal_name,
          // Left blank when it's the same, so the legal name keeps being used.
          publicName: found.name === app.legal_name ? '' : found.name,
          licenseState: app.license_state,
          licenseNumber: app.license_number,
          addressLine1: found.address_line1,
          addressLine2: found.address_line2 ?? '',
          postalCode: found.postal_code,
          phone: found.phone ?? '',
          lotSize: app.lot_size,
          website: found.website ?? '',
          representativeName: app.representative_name,
          representativeTitle: app.representative_title,
          email: found.email ?? '',
        }}
      />
    </div>
  );
}
