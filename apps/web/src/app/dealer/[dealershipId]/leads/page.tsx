import type { Metadata } from 'next';
import { MessageSquareIcon } from 'lucide-react';
import { getDealershipLeads } from '@carza/db';
import { formatRelativeTime } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { UserAvatar } from '@/components/feed/user-avatar';
import { PageHeader } from '@/components/layout/page-header';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Leads' };

/** Buyers who messaged this dealership about a car. Reading and replying from here isn't built yet. */
export default async function LeadsPage({ params }: { params: Promise<{ dealershipId: string }> }) {
  const { dealershipId } = await params;
  const { dealership } = await requireDealerMember(dealershipId);
  const leads = await getDealershipLeads(await createClient(), dealership.id);
  return (
    <>
      <PageHeader title="Leads" description="Buyers who messaged your dealership." />
      {leads.length ? (
        <ul className="divide-y rounded-2xl border">
          {leads.map((lead) => (
            <li key={lead.id} className="flex items-center gap-3 px-4 py-3">
              <UserAvatar
                name={lead.buyer?.display_name ?? 'Buyer'}
                path={lead.buyer?.avatar_path ?? null}
                className="size-10"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {lead.buyer?.display_name ?? 'A buyer'}
                </span>
                <span className="text-muted-foreground block truncate text-sm">
                  {lead.car ?? 'General question'}
                </span>
              </span>
              <span className="text-muted-foreground shrink-0 text-sm" suppressHydrationWarning>
                {lead.unread ? <span className="text-foreground font-semibold">New · </span> : null}
                {formatRelativeTime(lead.lastMessageAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          Icon={MessageSquareIcon}
          title="No leads yet"
          body="When buyers message you about a car, their conversations show up here."
        />
      )}
      <p className="text-muted-foreground text-sm">
        Opening and replying to a conversation from this screen isn’t available yet.
      </p>
    </>
  );
}
