import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealershipActivity } from '@carza/db';
import {
  ActivityFeed,
  DealerHeader,
  SectionTitle,
  backTo,
  dealerButton,
} from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Listing Activity' };

const PAGE = 100;

/**
 * What happened at the dealership, newest first, straight from the audit log, a hundred entries at a
 * time (`?before=` is the last one of the page before). RLS decides what each reader sees: staff get
 * cars, leads and sales; admins and the owner also get team and settings changes.
 */
export default async function DealerActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealershipId: string }>;
  searchParams: Promise<{ before?: string | string[] }>;
}) {
  const { dealershipId } = await params;
  const { before } = await searchParams;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const supabase = await createClient();
  const found = await getDealershipActivity(supabase, dealership.id, {
    limit: PAGE + 1,
    before: typeof before === 'string' && /^[0-9]{1,15}$/.test(before) ? Number(before) : undefined,
  });
  const activity = found.slice(0, PAGE);
  const last = found.length > PAGE ? activity.at(-1) : undefined;
  return (
    <>
      <DealerHeader
        title="Listing Activity"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />
      <section className="flex flex-col gap-3">
        <SectionTitle title="Activity History" />
        <ActivityFeed
          entries={activity}
          empty="Nothing has happened yet."
          timeZone={dealership.timezone}
        />
        {last ? (
          <Link
            href={`/dealer/${dealership.id}/activity?before=${last.id}` as Route}
            className={dealerButton('outline', 'self-start')}
          >
            Show older activity
          </Link>
        ) : null}
      </section>
    </>
  );
}
