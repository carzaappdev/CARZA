import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealership } from '@carza/db';
import { PageHeader } from '@/components/layout/page-header';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealership settings' };

/** The dealership's public details, as buyers see them. Editing them isn't built yet. */
export default async function DealerSettingsPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership } = await requireDealerMember(dealershipId);
  const details = await getDealership(await createClient(), dealership.id);
  const rows: [string, string | null | undefined][] = details
    ? [
        ['Name', details.name],
        [
          'Address',
          [
            details.address_line1,
            details.address_line2,
            `${details.city}, ${details.region} ${details.postal_code}`,
          ]
            .filter(Boolean)
            .join(', '),
        ],
        ['Phone', details.phone],
        ['Email', details.email],
        ['Website', details.website],
        ['About', details.description],
        ['Status', details.verification_status],
      ]
    : [];
  return (
    <>
      <PageHeader title="Settings" description="Your dealership’s public profile." />
      <dl className="divide-y rounded-2xl border">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:gap-4">
            <dt className="text-muted-foreground w-28 shrink-0 text-sm">{label}</dt>
            <dd className="min-w-0 text-[15px] break-words">{value || 'Not set'}</dd>
          </div>
        ))}
      </dl>
      {details?.verification_status === 'verified' ? (
        <Link
          href={`/dealers/${details.slug}` as Route}
          className="self-start text-sm font-semibold underline underline-offset-4"
        >
          See your public page
        </Link>
      ) : null}
      <p className="text-muted-foreground text-sm">
        Editing these details isn’t available yet. Contact Carza to change them.
      </p>
    </>
  );
}
