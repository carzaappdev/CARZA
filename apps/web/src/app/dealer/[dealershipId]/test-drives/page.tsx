import type { Metadata } from 'next';
import { CalendarClockIcon } from 'lucide-react';
import { getDealershipTestDrives } from '@carza/db';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Test drives' };

/** Test drive requests for this dealership's cars. Confirming or declining isn't built yet. */
export default async function TestDrivesPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership } = await requireDealerMember(dealershipId);
  const drives = await getDealershipTestDrives(await createClient(), dealership.id);
  const when = (iso: string) =>
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: dealership.timezone,
    }).format(new Date(iso));
  return (
    <>
      <PageHeader title="Test drives" description="Requests from buyers." />
      {drives.length ? (
        <ul className="divide-y rounded-2xl border">
          {drives.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {d.car ?? 'A car'} · {d.requester?.display_name ?? 'A buyer'}
                </span>
                <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize">
                  {d.status}
                </span>
              </div>
              <p className="text-muted-foreground text-sm">
                {d.confirmedTime
                  ? `Confirmed for ${when(d.confirmedTime)}`
                  : `Asked for ${d.proposedTimes.map(when).join(' or ')}`}
              </p>
              {d.note ? <p className="text-sm">“{d.note}”</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          Icon={CalendarClockIcon}
          title="No test drive requests"
          body="Requests for your cars show up here."
        />
      )}
      <p className="text-muted-foreground text-sm">
        Confirming or declining a request from this screen isn’t available yet.
      </p>
    </>
  );
}
