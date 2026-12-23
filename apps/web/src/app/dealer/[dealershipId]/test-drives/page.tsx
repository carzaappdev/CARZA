import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealershipTestDrives } from '@carza/db';
import {
  TEST_DRIVE_STATUS_LABELS,
  formatTestDriveTime,
  isoToZonedInput,
  testDriveDealerActions,
  timeZoneLabel,
} from '@carza/shared';
import { TestDriveActions } from '@/components/dealer/test-drive-actions';
import { Blank, DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Test Drives' };

type Drive = Awaited<ReturnType<typeof getDealershipTestDrives>>[number];

/**
 * Test drive requests for this dealership's cars. Every time on this screen is the dealership's own
 * local time, with the zone named, and that is how the buyer is told too.
 */
export default async function TestDrivesPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const drives = await getDealershipTestDrives(await createClient(), dealership.id);
  const zone = dealership.timezone;
  const now = new Date();
  const earliest = isoToZonedInput(now.toISOString(), zone);
  const groups: [string, Drive[], string][] = [
    ['To confirm', drives.filter((d) => d.status === 'requested'), 'No requests waiting for you.'],
    ['Confirmed', drives.filter((d) => d.status === 'confirmed'), 'No confirmed test drives.'],
    [
      'Past',
      drives.filter((d) => d.status !== 'requested' && d.status !== 'confirmed'),
      'Nothing here yet.',
    ],
  ];

  return (
    <>
      <DealerHeader
        title="Test Drives"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />
      <p className="text-muted-foreground -mt-3 text-sm">
        Times are your dealership’s local time: {timeZoneLabel(zone)}.
      </p>
      {groups.map(([title, list, empty]) => (
        <section key={title} className="flex flex-col gap-3">
          <SectionTitle
            title={title}
            action={
              list.length ? (
                <span className="bg-muted rounded-full px-2 py-1 text-[10px] leading-none font-bold tabular-nums">
                  {list.length}
                </span>
              ) : null
            }
          />
          {list.length ? (
            <ul className="grid gap-2.5 lg:grid-cols-2">
              {list.map((drive) => (
                <li
                  key={drive.id}
                  className="bg-card flex flex-col gap-2.5 rounded-[14px] border p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <b className="block text-sm break-words">
                        {drive.requester?.display_name ?? 'A former member'}
                      </b>
                      {drive.listingId ? (
                        <Link
                          href={`/dealer/${dealership.id}/inventory/${drive.listingId}` as Route}
                          className="text-muted-foreground text-xs underline-offset-2 hover:underline"
                        >
                          {drive.car}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground text-xs">
                          A car no longer listed
                        </span>
                      )}
                    </div>
                    <span className="bg-muted shrink-0 rounded-full px-2 py-1 text-[10px] leading-none font-bold">
                      {TEST_DRIVE_STATUS_LABELS[drive.status]}
                    </span>
                  </div>
                  {drive.confirmedTime ? (
                    <p className="font-display text-lg leading-tight font-bold tracking-tight">
                      {formatTestDriveTime(drive.confirmedTime, zone)}
                    </p>
                  ) : (
                    <p className="text-sm">
                      <span className="text-muted-foreground block text-xs">Asked for</span>
                      {drive.proposedTimes.map((t) => formatTestDriveTime(t, zone)).join(' · ')}
                    </p>
                  )}
                  {drive.note ? (
                    <p className="text-muted-foreground text-sm">Buyer: “{drive.note}”</p>
                  ) : null}
                  {drive.dealerNote ? (
                    <p className="text-muted-foreground text-sm">You: “{drive.dealerNote}”</p>
                  ) : null}
                  <TestDriveActions
                    dealershipId={dealership.id}
                    requestId={drive.id}
                    buyer={
                      drive.requester && {
                        name: drive.requester.display_name,
                        conversationId: drive.conversationId,
                      }
                    }
                    can={testDriveDealerActions(drive.status, drive.confirmedTime, now)}
                    proposed={drive.proposedTimes
                      // Times that have already gone can't be confirmed.
                      .filter((t) => new Date(t) > now)
                      .map(
                        (t) => [isoToZonedInput(t, zone), formatTestDriveTime(t, zone)] as const,
                      )}
                    confirmed={isoToZonedInput(drive.confirmedTime, zone)}
                    earliest={earliest}
                    timeZone={timeZoneLabel(zone)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Blank>{empty}</Blank>
          )}
        </section>
      ))}
    </>
  );
}
