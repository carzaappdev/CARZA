import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getServiceApplication } from '@carza/db';
import { AccessKicker, AccessNote } from '@/components/dealer/access';
import { ServiceApplicationForm } from '@/components/dealer/service-application-form';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Update application' };

/**
 * Corrects a service shop application that is still open (waiting for Carza, or sent back for more
 * information). RLS returns the application only to the business's owner; the database refuses the
 * update for anyone else, and once Carza has decided.
 */
export default async function EditServiceApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  await requireUser('/service-shop/application', '/service-shop/login');
  const { d } = await searchParams;
  const found = z.guid().safeParse(d).success
    ? await getServiceApplication(await createClient(), d as string)
    : null;
  const app = found?.application;
  const open = found?.shop.status === 'pending' || found?.shop.status === 'needs_info';
  if (!found || !app || !open) redirect('/service-shop/application');
  const { shop } = found;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>Carza / Service application</AccessKicker>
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
      <ServiceApplicationForm
        mode="edit"
        dealershipId={found.id}
        initial={{
          legalName: app.legal_name,
          // Left blank when it's the same, so the legal name keeps being used.
          publicName: shop.name === app.legal_name ? '' : shop.name,
          registrationState: app.registration_state,
          registrationNumber: app.registration_number ?? '',
          addressLine1: found.address_line1,
          addressLine2: found.address_line2 ?? '',
          postalCode: found.postal_code,
          categories: shop.categories.join(','),
          description: shop.description ?? '',
          showAddress: shop.address_line1 ? 'on' : '',
          phone: shop.phone ?? found.phone ?? '',
          website: found.website ?? '',
          representativeName: app.representative_name,
          representativeTitle: app.representative_title,
          email: found.email ?? '',
        }}
      />
    </div>
  );
}
