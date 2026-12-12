import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getServiceInquiry } from '@carza/db';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Conversation } from '@/components/messages/conversation';
import { requireServiceMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Message' };

/**
 * One member's conversation with the shop: their messages and the shop's replies (anyone on the team
 * answers as the shop). It is read as the signed-in user and must belong to the shop in the address.
 */
export default async function ServiceMessagePage({
  params,
}: {
  params: Promise<{ dealershipId: string; conversationId: string }>;
}) {
  const { dealershipId, conversationId } = await params;
  const { dealership, user } = await requireServiceMember(dealershipId);
  if (!z.guid().safeParse(conversationId).success) notFound();
  const inquiry = await getServiceInquiry(await createClient(), conversationId);
  if (!inquiry || inquiry.dealershipId !== dealership.id) notFound();
  const member = inquiry.member ?? {
    id: 'former-member',
    username: '',
    display_name: 'A former member',
    avatar_path: null,
    badge: null,
  };

  return (
    <div className="-mx-4 -mt-5 -mb-10 flex flex-1 flex-col sm:-mx-6 md:mx-0 md:-my-4">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 flex items-center gap-2 border-b px-3 py-2.5 backdrop-blur">
        <Link
          href={`/dealer/${dealership.id}/service/messages` as Route}
          aria-label="Back to messages"
          className="hover:bg-accent focus-visible:ring-ring/50 grid size-10 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-5" aria-hidden />
        </Link>
        <UserAvatar
          name={member.display_name}
          path={member.avatar_path}
          badge={member.badge}
          className="size-9 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] leading-tight font-bold">{member.display_name}</h1>
          <p className="text-muted-foreground truncate text-xs">Wrote to your shop</p>
        </div>
      </header>
      <Conversation
        key={inquiry.id}
        conversationId={inquiry.id}
        viewerId={user.id}
        other={member}
        teamIds={inquiry.teamIds}
        initialMessages={inquiry.messages}
        initialHasOlder={inquiry.hasOlder}
        // A member whose account is gone can't be answered.
        canSend={inquiry.member !== null}
        // Reporting stays; blocking is between members, and this is the shop's inbox.
        safety={{ reportOnly: 'the member' }}
        intro={
          <p className="text-muted-foreground py-6 text-center text-sm">
            {member.display_name} wrote to your shop from its listing. Anyone on your team can
            reply; the member sees the shop’s name.
          </p>
        }
      />
    </div>
  );
}
