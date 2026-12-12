import type { Metadata } from 'next';
import { getDealershipActivity } from '@carza/db';
import { ActivityFeed, DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Listing Activity' };

/**
 * What happened at the dealership, newest first, straight from the audit log. RLS decides what each
 * reader sees: staff get cars, leads and sales; admins and the owner also get team and settings
 * changes.
 */
export default async function DealerActivityPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const supabase = await createClient();
  const activity = await getDealershipActivity(supabase, dealership.id, { limit: 100 });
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
      </section>
    </>
  );
}
