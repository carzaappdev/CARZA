import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { WrenchIcon } from 'lucide-react';
import { getServiceShopsForReview } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  SERVICE_CATEGORIES,
  formatDay,
  type VerificationStatus,
} from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Shop applications' };

type Queue = { key: string; label: string; statuses: VerificationStatus[] };
const TO_REVIEW: Queue = { key: 'review', label: 'To review', statuses: ['pending'] };
const QUEUES: Queue[] = [
  TO_REVIEW,
  { key: 'waiting', label: 'Waiting on shop', statuses: ['needs_info'] },
  { key: 'approved', label: 'Approved', statuses: ['verified'] },
  { key: 'closed', label: 'Declined & suspended', statuses: ['rejected', 'suspended'] },
];

const serviceTitle = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug)?.title;

/**
 * Carza's review queue for service shops. Admins only: the page checks, RLS returns unlisted shops and
 * their applications to admins alone, and every decision is checked again by the database.
 */
export default async function ShopApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  await requireAdmin('/account/shop-applications');
  const { q } = await searchParams;
  const queue = QUEUES.find((x) => x.key === q) ?? TO_REVIEW;
  const shops = await getServiceShopsForReview(await createClient(), queue.statuses);

  return (
    <>
      <PageHeader
        title="Shop applications"
        description="Approve, send back, decline or suspend service shops."
      />
      <nav aria-label="Queues" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {QUEUES.map((x) => (
          <Link
            key={x.key}
            href={`/account/shop-applications?q=${x.key}` as Route}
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
      {shops.length ? (
        <ul className="divide-y rounded-2xl border">
          {shops.map((s) => (
            <li key={s.dealership_id}>
              <Link
                href={`/account/shop-applications/service/${s.dealership_id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-1 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold break-words">{s.name}</span>
                  <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                    {DEALERSHIP_STATUS_LABELS[s.status]}
                  </span>
                </span>
                <span className="text-muted-foreground text-sm">
                  Service shop · {s.city}, {s.region} ·{' '}
                  {s.categories.map(serviceTitle).filter(Boolean).join(', ')}
                </span>
                <span className="text-muted-foreground text-xs">
                  {s.application
                    ? `Submitted ${formatDay(s.application.submitted_at, s.timezone)}`
                    : `Created ${formatDay(s.created_at, s.timezone)}`}
                  {s.status === 'verified' && s.paused ? ' · Paused by the shop' : ''}
                  {s.status === 'verified' && s.websiteChanged ? ' · Website changed' : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState Icon={WrenchIcon} title="Nothing here" body="No shops in this queue." />
      )}
    </>
  );
}
