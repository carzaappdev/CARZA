import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealershipLeads } from '@carza/db';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, formatRelativeTime } from '@carza/shared';
import { Blank, DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { UserAvatar } from '@/components/feed/user-avatar';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Leads & Messages' };

/** Buyers who wrote to this dealership about a car, most recent first, with where each lead stands. */
export default async function LeadsPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealershipId: string }>;
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const { status } = await searchParams;
  const leads = await getDealershipLeads(await createClient(), dealership.id);
  const filter = LEAD_STATUSES.find((s) => s === status) ?? null;
  const shown = filter ? leads.filter((l) => l.status === filter) : leads;
  const here = `/dealer/${dealership.id}/leads`;
  const tab = (active: boolean) =>
    cn(
      'focus-visible:ring-ring/50 rounded-[10px] border px-2.5 py-2 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-[3px]',
      active ? 'bg-foreground text-background border-foreground' : 'bg-muted text-muted-foreground',
    );
  return (
    <>
      <DealerHeader
        title="Leads & Messages"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />
      <SectionTitle title="Buyer Leads" />
      <nav aria-label="Lead status" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <Link
          href={here as Route}
          aria-current={filter ? undefined : 'page'}
          className={tab(!filter)}
        >
          All <span className="ml-0.5 tabular-nums opacity-70">{leads.length}</span>
        </Link>
        {LEAD_STATUSES.map((s) => (
          <Link
            key={s}
            href={`${here}?status=${s}` as Route}
            aria-current={filter === s ? 'page' : undefined}
            className={tab(filter === s)}
          >
            {LEAD_STATUS_LABELS[s]}{' '}
            <span className="ml-0.5 tabular-nums opacity-70">
              {leads.filter((l) => l.status === s).length}
            </span>
          </Link>
        ))}
      </nav>
      {shown.length ? (
        <ul className="bg-card divide-y rounded-2xl border">
          {shown.map((lead) => (
            <li key={lead.id}>
              <Link
                href={`${here}/${lead.id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-3 px-3.5 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <UserAvatar
                  name={lead.buyer?.display_name ?? 'A buyer'}
                  path={lead.buyer?.avatar_path ?? null}
                  className="size-10 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block truncate text-sm',
                      lead.unread ? 'font-bold' : 'font-semibold',
                    )}
                  >
                    {lead.buyer?.display_name ?? 'A buyer'}
                  </span>
                  <span className="text-muted-foreground block truncate text-xs">
                    {lead.car ?? 'A car that is no longer listed'} ·{' '}
                    {formatRelativeTime(lead.lastMessageAt)}
                  </span>
                </span>
                <span className="bg-muted shrink-0 rounded-full px-2 py-1 text-[10px] leading-none font-bold">
                  {LEAD_STATUS_LABELS[lead.status]}
                </span>
                {lead.unread ? (
                  <span
                    className="bg-foreground size-2.5 shrink-0 rounded-full"
                    aria-label="Unread"
                  />
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Blank>
          {leads.length
            ? `No ${filter ? LEAD_STATUS_LABELS[filter].toLowerCase() : ''} leads.`
            : 'No leads yet. Buyers who message you about a car appear here.'}
        </Blank>
      )}
    </>
  );
}
