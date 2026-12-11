import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { WrenchIcon } from 'lucide-react';
import { getPartsShopsForReview, getServiceShopsForReview } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  PART_CATEGORY_LABELS,
  formatDay,
  serviceTitle,
} from '@carza/shared';
import { QueueNav, reviewQueues } from '@/components/dealer/review-page';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Shop applications' };

/**
 * Carza's review queue for service shops and parts shops, newest first. Admins only: the page checks,
 * RLS returns unlisted shops and their applications to admins alone, and every decision is checked
 * again by the database.
 */
export default async function ShopApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  await requireAdmin('/account/shop-applications');
  const { q } = await searchParams;
  const { queues, queue } = reviewQueues(q, 'shop');
  const supabase = await createClient();
  const [service, parts] = await Promise.all([
    getServiceShopsForReview(supabase, queue.statuses),
    getPartsShopsForReview(supabase, queue.statuses),
  ]);
  const shops = [
    ...service.map((s) => ({
      ...s,
      kind: 'service',
      label: 'Service shop',
      offers: s.categories.map(serviceTitle).filter(Boolean).join(', '),
    })),
    ...parts.map((s) => ({
      ...s,
      kind: 'parts',
      label: 'Parts shop',
      offers: s.categories.map((c) => PART_CATEGORY_LABELS[c]).join(', '),
    })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <>
      <PageHeader
        title="Shop applications"
        description="Approve, send back, decline or suspend service shops and parts shops."
      />
      <QueueNav queues={queues} queue={queue} path="/account/shop-applications" />
      {shops.length ? (
        <ul className="divide-y rounded-2xl border">
          {shops.map((s) => (
            <li key={`${s.kind}:${s.dealership_id}`}>
              <Link
                href={`/account/shop-applications/${s.kind}/${s.dealership_id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-1 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold break-words">{s.name}</span>
                  <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                    {DEALERSHIP_STATUS_LABELS[s.status]}
                  </span>
                </span>
                <span className="text-muted-foreground text-sm">
                  {s.label} · {s.city}, {s.region} · {s.offers}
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
