import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { CalendarClockIcon } from 'lucide-react';
import { getMyTestDrives } from '@carza/db';
import { TEST_DRIVE_STATUS_LABELS, formatTestDriveTime } from '@carza/shared';
import { CancelTestDriveButton } from '@/components/account/cancel-test-drive';
import { EmptyState } from '@/components/feedback/empty-state';
import { SEARCH_HREF } from '@/components/layout/nav';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Test drives' };

/**
 * The test drives this member has asked for. Times are shown in the dealership's own time zone, with
 * the zone named: that is where the car is, and how the dealer confirmed it.
 */
export default async function TestDrivesPage() {
  const user = await requireUser('/account/test-drives');
  const drives = await getMyTestDrives(await createClient(), user.id);
  return (
    <>
      <PageHeader title="Test drives" description="Test drives you’ve requested." />
      {drives.length ? (
        <ul className="flex flex-col gap-3">
          {drives.map((drive) => {
            const zone = drive.dealership?.timezone ?? 'UTC';
            const open = drive.status === 'requested' || drive.status === 'confirmed';
            return (
              <li key={drive.id} className="bg-card flex flex-col gap-2.5 rounded-2xl border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {drive.car ? (
                      <Link
                        href={`/listings/${drive.car.id}` as Route}
                        className="block font-semibold break-words underline-offset-4 hover:underline"
                      >
                        {drive.car.title}
                      </Link>
                    ) : (
                      <span className="font-semibold">A car that is no longer listed</span>
                    )}
                    <span className="text-muted-foreground block text-sm">
                      {drive.dealership?.name ?? 'Dealer'}
                    </span>
                  </div>
                  <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                    {TEST_DRIVE_STATUS_LABELS[drive.status]}
                  </span>
                </div>
                {drive.confirmedTime ? (
                  <div>
                    <p className="font-display text-lg leading-tight font-bold tracking-tight">
                      {formatTestDriveTime(drive.confirmedTime, zone)}
                    </p>
                    {drive.dealership ? (
                      <p className="text-muted-foreground mt-1 text-sm">
                        {drive.dealership.address_line1}, {drive.dealership.city},{' '}
                        {drive.dealership.region}
                        {drive.dealership.phone ? ` · ${drive.dealership.phone}` : ''}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm">
                    <span className="text-muted-foreground block text-xs">You asked for</span>
                    {drive.proposedTimes.map((t) => formatTestDriveTime(t, zone)).join(' · ')}
                  </p>
                )}
                {drive.dealerNote ? (
                  <p className="bg-muted rounded-xl px-3 py-2 text-sm">
                    <span className="text-muted-foreground block text-xs">From the dealer</span>
                    {drive.dealerNote}
                  </p>
                ) : null}
                {open ? <CancelTestDriveButton requestId={drive.id} /> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          Icon={CalendarClockIcon}
          title="No test drives yet"
          body="Request one from any dealer listing."
          action={
            <Button asChild>
              <Link href={SEARCH_HREF}>Browse cars</Link>
            </Button>
          }
        />
      )}
    </>
  );
}
