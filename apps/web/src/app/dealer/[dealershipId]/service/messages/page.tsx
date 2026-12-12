import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getServiceInquiries } from '@carza/db';
import { formatRelativeTime } from '@carza/shared';
import { Blank, DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { UserAvatar } from '@/components/feed/user-avatar';
import { requireServiceMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Messages' };

/**
 * Members who wrote to this shop from its listing, most recent first: the team's one inbox. Anyone on
 * the team can answer; the database shows these only while CARZA approves of the shop.
 */
export default async function ServiceMessagesPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role, tools } = await requireServiceMember(dealershipId);
  const inquiries = await getServiceInquiries(await createClient(), dealership.id);
  const here = `/dealer/${dealership.id}/service/messages`;
  return (
    <>
      <DealerHeader
        title="Messages"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />
      <SectionTitle title="Member Messages" />
      {inquiries.length ? (
        <ul className="bg-card divide-y rounded-2xl border">
          {inquiries.map((inquiry) => {
            const name = inquiry.member?.display_name ?? 'A former member';
            return (
              <li key={inquiry.id}>
                <Link
                  href={`${here}/${inquiry.id}` as Route}
                  className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-3 px-3.5 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
                >
                  <UserAvatar
                    name={name}
                    path={inquiry.member?.avatar_path ?? null}
                    badge={inquiry.member?.badge ?? null}
                    className="size-10 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate text-sm',
                        inquiry.unread ? 'font-bold' : 'font-semibold',
                      )}
                    >
                      {name}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {inquiry.member ? `@${inquiry.member.username} · ` : ''}
                      {formatRelativeTime(inquiry.lastMessageAt)}
                    </span>
                  </span>
                  {inquiry.unanswered ? (
                    <span className="bg-muted shrink-0 rounded-full px-2 py-1 text-[10px] leading-none font-bold">
                      Not answered
                    </span>
                  ) : null}
                  {inquiry.unread ? (
                    <span
                      className="bg-foreground size-2.5 shrink-0 rounded-full"
                      aria-label="Unread"
                    />
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Blank>No messages yet. Members who message your shop from its listing appear here.</Blank>
      )}
    </>
  );
}
