import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StoreIcon } from 'lucide-react';
import { getDealershipsForReview } from '@carza/db';
import { DEALERSHIP_STATUS_LABELS, LOT_SIZE_LABELS, type VerificationStatus } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Dealer applications' };

type Queue = { key: string; label: string; statuses: VerificationStatus[] };
const TO_REVIEW: Queue = { key: 'review', label: 'To review', statuses: ['pending'] };
const QUEUES: Queue[] = [
  TO_REVIEW,
  { key: 'waiting', label: 'Waiting on dealer', statuses: ['needs_info'] },
  { key: 'approved', label: 'Approved', statuses: ['verified'] },
  { key: 'closed', label: 'Declined & suspended', statuses: ['rejected', 'suspended'] },
];

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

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
  const queue = QUEUES.find((x) => x.key === q) ?? TO_REVIEW;
  const dealerships = await getDealershipsForReview(await createClient(), queue.statuses);

  return (
    <>
      <PageHeader
        title="Dealer applications"
        description="Approve, send back, decline or suspend dealerships."
      />
      <nav aria-label="Queues" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {QUEUES.map((x) => (
          <Link
            key={x.key}
            href={`/account/dealer-applications?q=${x.key}` as Route}
            aria-current={x === queue ? 'page' : undefined}
            className={cn(
              'focus-visible:ring-ring/50 rounded-[10px] border px-3 py-2 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-[3px]',
              x === queue
                ? 'bg-foreground text-background border-foreground'
                : 'bg-muted text-muted-foreground',
            )}
          >
            {x.label}
          </Link>
        ))}
      </nav>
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
                    ? `Submitted ${date.format(new Date(d.application.submitted_at))}`
                    : `Created ${date.format(new Date(d.created_at))}`}{' '}
                  · {d.documentCount} {d.documentCount === 1 ? 'document' : 'documents'}
                  {d.verification_status === 'verified' && d.website && !d.website_reviewed_at
                    ? ' · Website changed'
                    : ''}
                  {d.detailsChangedAt
                    ? ` · Details changed ${date.format(new Date(d.detailsChangedAt))}`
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
