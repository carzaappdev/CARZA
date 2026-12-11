import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getDealerApplication, getDealershipActivity } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  DEALER_DOCUMENT_KIND_LABELS,
  LOT_SIZE_LABELS,
  stateName,
  dealerReviewActions,
  type DealerDocumentKind,
} from '@carza/shared';
import { OpenDocumentButton } from '@/components/dealer/documents';
import {
  ReviewAccount,
  ReviewFacts,
  ReviewHistory,
  ReviewWebsite,
} from '@/components/dealer/review-page';
import { ReviewPanel } from '@/components/dealer/review-panel';
import { getUser, requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer application' };

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * One dealership, for Carza's reviewer: what was submitted, the private documents, who to contact, the
 * full history including Carza's own notes, and the decision. Admins only.
 */
export default async function DealerApplicationReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  const { id } = await params;
  await requireAdmin(`/account/dealer-applications/${id}`);
  if (!z.guid().safeParse(id).success) notFound();

  const supabase = await createClient();
  // The fingerprint is taken BEFORE the details are read, never alongside them. If the applicant
  // changes something in between, this screen shows the newer details with the older fingerprint and
  // the decision is refused: the safe way round. (Read after, it could vouch for details never shown.)
  const { data: seenVersion } = await supabase.rpc('dealer_review_version', {
    p_dealership_id: id,
  });
  const [dealership, history, owners, me] = await Promise.all([
    getDealerApplication(supabase, id),
    getDealershipActivity(supabase, id, { limit: 100 }),
    supabase.rpc('admin_dealership_owner', { p_dealership_id: id }),
    getUser(),
  ]);
  if (!dealership) notFound();
  const app = dealership.application;
  const mine = owners.data?.some((o) => o.user_id === me?.id) ?? false;
  const facts: [string, string | null | undefined][] = [
    ['Legal name', app?.legal_name],
    ['Public name', dealership.name],
    ['Dealer license', app ? `${stateName(app.license_state)} · ${app.license_number}` : null],
    [
      'Address',
      [
        dealership.address_line1,
        dealership.address_line2,
        `${dealership.city}, ${dealership.region} ${dealership.postal_code}`,
      ]
        .filter(Boolean)
        .join(', '),
    ],
    ['Business phone', dealership.phone],
    ['Business email', dealership.email],
    ['Lot size', app ? LOT_SIZE_LABELS[app.lot_size] : null],
    ['Representative', app ? `${app.representative_name}, ${app.representative_title}` : null],
    ['Submitted', app ? dateTime.format(new Date(app.submitted_at)) : null],
    ['Applicant’s note', app?.applicant_note],
    ['Last message to the dealership', app?.review_message],
  ];

  return (
    <>
      <Link
        href="/account/dealer-applications"
        className="text-muted-foreground hover:text-foreground -mb-2 flex items-center gap-1 self-start text-sm font-semibold"
      >
        <ChevronLeftIcon className="size-4" aria-hidden /> All applications
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display min-w-0 text-2xl font-bold tracking-tight break-words sm:text-3xl">
          {dealership.name}
        </h1>
        <span className="bg-muted rounded-full px-3 py-1 text-sm font-semibold">
          {DEALERSHIP_STATUS_LABELS[dealership.verification_status]}
        </span>
      </div>

      <section aria-labelledby="decision" className="flex flex-col gap-3 rounded-2xl border p-4">
        <h2 id="decision" className="font-display text-lg font-bold">
          Decision
        </h2>
        {mine ? (
          <p className="text-muted-foreground text-sm">
            You belong to this dealership, so another CARZA admin has to review it.
          </p>
        ) : (
          <ReviewPanel
            dealershipId={dealership.id}
            seenVersion={seenVersion ?? ''}
            actions={dealerReviewActions(dealership.verification_status, {
              address: dealership.website,
              reviewed: dealership.website_reviewed_at !== null,
            })}
          />
        )}
      </section>

      <section aria-labelledby="details" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="details" className="font-display text-lg font-bold">
          Application
        </h2>
        <ReviewFacts facts={facts}>
          {dealership.website ? (
            <ReviewWebsite
              website={dealership.website}
              reviewedAt={dealership.website_reviewed_at}
            />
          ) : null}
        </ReviewFacts>
      </section>

      <ReviewAccount owners={owners.data} business="dealership" />

      <section aria-labelledby="documents" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="documents" className="font-display text-lg font-bold">
          Verification documents
        </h2>
        {dealership.documents.length ? (
          <ul className="divide-y">
            {dealership.documents.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">
                    {DEALER_DOCUMENT_KIND_LABELS[doc.kind as DealerDocumentKind] ?? 'Document'}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {doc.file_name} · {dateTime.format(new Date(doc.created_at))}
                  </span>
                </span>
                <OpenDocumentButton documentId={doc.id} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            Nothing uploaded yet. An application can’t be approved without at least one document.
          </p>
        )}
      </section>

      <ReviewHistory history={history} />
    </>
  );
}
