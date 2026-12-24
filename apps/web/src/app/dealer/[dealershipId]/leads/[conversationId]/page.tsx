import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getDealerLead } from '@carza/db';
import { LISTING_STATUS_LABELS, formatPrice } from '@carza/shared';
import { LeadStatusPicker } from '@/components/dealer/lead-status';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Conversation } from '@/components/messages/conversation';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Lead' };

/**
 * One lead: the buyer's messages and the dealership's replies (anyone on the team answers as the
 * dealership), the car it is about, and where the lead stands. The lead is read as the signed-in user
 * and must belong to the dealership in the address.
 */
export default async function LeadPage({
  params,
}: {
  params: Promise<{ dealershipId: string; conversationId: string }>;
}) {
  const { dealershipId, conversationId } = await params;
  const { dealership, user } = await requireDealerMember(dealershipId);
  if (!z.guid().safeParse(conversationId).success) notFound();
  const lead = await getDealerLead(await createClient(), conversationId);
  if (!lead || lead.dealershipId !== dealership.id) notFound();
  const buyer = lead.buyer ?? {
    id: 'former-member',
    username: '',
    display_name: 'A former member',
    avatar_path: null,
    badge: null,
  };

  return (
    <div className="-mx-4 -mt-5 -mb-10 flex flex-1 flex-col sm:-mx-6 md:mx-0 md:-my-4">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 flex flex-col gap-2.5 border-b px-3 py-2.5 backdrop-blur">
        <div className="flex items-center gap-2">
          <Link
            href={`/dealer/${dealership.id}/leads` as Route}
            aria-label="Back to leads"
            className="hover:bg-accent focus-visible:ring-ring/50 grid size-10 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
          >
            <ChevronLeftIcon className="size-5" aria-hidden />
          </Link>
          <UserAvatar
            name={buyer.display_name}
            path={buyer.avatar_path}
            badge={buyer.badge}
            className="size-9 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] leading-tight font-bold">{buyer.display_name}</h1>
            {lead.car ? (
              <Link
                href={`/dealer/${dealership.id}/inventory/${lead.car.id}` as Route}
                className="text-muted-foreground block truncate text-xs underline-offset-2 hover:underline"
              >
                {lead.car.title} · {formatPrice(lead.car.priceCents)} ·{' '}
                {LISTING_STATUS_LABELS[lead.car.status]}
              </Link>
            ) : (
              <p className="text-muted-foreground truncate text-xs">
                A car that is no longer listed
              </p>
            )}
          </div>
        </div>
        <LeadStatusPicker conversationId={lead.id} status={lead.status} />
      </header>
      <Conversation
        key={lead.id}
        conversationId={lead.id}
        viewerId={user.id}
        other={buyer}
        teamIds={lead.teamIds}
        initialMessages={lead.messages}
        initialHasOlder={lead.hasOlder}
        // A buyer whose account is gone can't be answered.
        canSend={lead.buyer !== null}
        // Reporting stays; blocking is between members, and this is the dealership's inbox.
        safety={{ reportOnly: 'the buyer' }}
        refreshOnReply={lead.status === 'new'}
        intro={
          <p className="text-muted-foreground py-6 text-center text-sm">
            {buyer.display_name} asked about{' '}
            {lead.car ? lead.car.title : 'a car that is no longer listed'}. Anyone on your team can
            reply; the buyer sees {dealership.name}.
          </p>
        }
      />
    </div>
  );
}
