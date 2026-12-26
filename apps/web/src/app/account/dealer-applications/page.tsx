import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StoreIcon } from 'lucide-react';
import { getDealershipsForReview } from '@carza/db';
import { DEALERSHIP_STATUS_LABELS, LOT_SIZE_LABELS } from '@carza/shared';
import { formatDay } from '@/components/dealer/ui';
import { QueueNav, reviewQueues } from '@/components/dealer/review-page';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer applications' };

/**
 * Carza's review queue for dealerships. Admins only: the page checks, RLS returns these rows to admins
 * alone, and every decision is checked again by the database.
 */
export default async function DealerApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  await requireAdmin('/account/dealer-applications');
  const { q } = await searchParams;
  const { queues, queue } = reviewQueues(q, 'dealer');
  const dealerships = await getDealershipsForReview(await createClient(), queue.statuses);

  return (
    <>
      <PageHeader
        title="Dealer applications"
        description="Approve, send back, decline or suspend dealerships."
      />
      <QueueNav queues={queues} queue={queue} path="/account/dealer-applications" />
      {dealerships.length ? (
        <ul className="divide-y rounded-2xl border">
          {dealerships.map((d) => (
            <li key={d.id}>
              <Link
                href={`/account/dealer-applications/${d.id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-1 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold break-words">{d.name}</span>
                  <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                    {DEALERSHIP_STATUS_LABELS[d.verification_status]}
                  </span>
                </span>
                <span className="text-muted-foreground text-sm">
                  {d.city}, {d.region}
                  {d.application
                    ? ` · ${d.application.license_state} license · ${LOT_SIZE_LABELS[d.application.lot_size]}`
                    : ''}
                </span>
                <span className="text-muted-foreground text-xs">
                  {d.application
                    ? `Submitted ${formatDay(d.application.submitted_at, d.timezone)}`
                    : `Created ${formatDay(d.created_at, d.timezone)}`}{' '}
                  · {d.documentCount} {d.documentCount === 1 ? 'document' : 'documents'}
                  {d.verification_status === 'verified' && d.website && !d.website_reviewed_at
                    ? ' · Website changed'
                    : ''}
                  {d.detailsChangedAt
                    ? ` · Details changed ${formatDay(d.detailsChangedAt, d.timezone)}`
                    : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState Icon={StoreIcon} title="Nothing here" body="No dealerships in this queue." />
      )}
    </>
  );
}
