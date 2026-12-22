import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { SendIcon, StoreIcon, WrenchIcon, type LucideIcon } from 'lucide-react';
import { getDealerThreads, getInbox, getServiceThreads } from '@carza/db';
import { formatRelativeTime } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Messages' };

const sectionTitle =
  'text-muted-foreground bg-muted/40 border-b px-4 py-2 text-xs font-bold tracking-wide uppercase';

export default async function MessagesPage() {
  const user = await requireUser('/messages');
  const supabase = await createClient();
  const [threads, dealerThreads, serviceThreads] = await Promise.all([
    getInbox(supabase, user.id),
    // Conversations with dealers about their cars, and with service shops: part of the Marketplace, so
    // the full app only.
    FULL_EXPERIENCE ? getDealerThreads(supabase, user.id) : [],
    FULL_EXPERIENCE ? getServiceThreads(supabase) : [],
  ]);
  const withBusinesses = dealerThreads.length > 0 || serviceThreads.length > 0;

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <h1 className="font-display border-b px-4 py-4 text-xl font-bold tracking-tight">Messages</h1>
      {dealerThreads.length ? (
        <section aria-labelledby="dealer-threads">
          <h2 id="dealer-threads" className={sectionTitle}>
            Dealers
          </h2>
          <ul>
            {dealerThreads.map((t) => (
              <BusinessThread
                key={t.conversationId}
                Icon={StoreIcon}
                conversationId={t.conversationId}
                name={t.dealership.name}
                about={t.car?.title ?? 'A car that is no longer listed'}
                lastMessageAt={t.lastMessageAt}
                unread={t.unread}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {serviceThreads.length ? (
        <section aria-labelledby="service-threads">
          <h2 id="service-threads" className={sectionTitle}>
            Service shops
          </h2>
          <ul>
            {serviceThreads.map((t) => (
              <BusinessThread
                key={t.conversationId}
                Icon={WrenchIcon}
                conversationId={t.conversationId}
                name={t.shop.name}
                about={t.open ? 'Service shop' : 'Not taking messages right now'}
                lastMessageAt={t.lastMessageAt}
                unread={t.unread}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {withBusinesses && threads.length ? <h2 className={sectionTitle}>People</h2> : null}
      {threads.length ? (
        <ul>
          {threads.map((t) => (
            <li key={t.conversationId} className="border-b">
              <Link
                href={`/messages/${t.conversationId}` as Route}
                className="hover:bg-accent/50 focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
              >
                <UserAvatar
                  name={t.other.display_name}
                  path={t.other.avatar_path}
                  badge={t.other.badge}
                  className="size-12"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span className={cn('truncate text-[15px]', t.unread && 'font-bold')}>
                      {t.other.display_name}
                    </span>
                    <span className="text-muted-foreground shrink-0 text-sm">
                      · {formatRelativeTime(t.lastMessageAt)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'block truncate text-sm',
                      t.unread ? 'text-foreground font-semibold' : 'text-muted-foreground',
                    )}
                  >
                    {t.lastFromViewer ? 'You: ' : ''}
                    {t.lastBody}
                  </span>
                </span>
                {t.unread ? (
                  <span className="bg-primary size-2.5 shrink-0 rounded-full" aria-label="Unread" />
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : withBusinesses ? null : (
        <div className="p-4">
          <EmptyState
            Icon={SendIcon}
            title="No messages yet"
            body="Message someone from their profile. Plan a cruise, ask about a build, or just say hi."
            action={
              <Button asChild className="rounded-full">
                <Link href="/explore">Find people</Link>
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}

/** One conversation with a business (a dealership about a car, a service shop) in the inbox. */
function BusinessThread({
  Icon,
  conversationId,
  name,
  about,
  lastMessageAt,
  unread,
}: {
  Icon: LucideIcon;
  conversationId: string;
  name: string;
  /** What the conversation is about, under the name: the car, or what kind of business it is. */
  about: string;
  lastMessageAt: string;
  unread: boolean;
}) {
  return (
    <li className="border-b">
      <Link
        href={`/messages/${conversationId}` as Route}
        className="hover:bg-accent/50 focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
      >
        <span className="bg-muted grid size-12 shrink-0 place-items-center rounded-full">
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className={cn('truncate text-[15px]', unread && 'font-bold')}>{name}</span>
            <span className="text-muted-foreground shrink-0 text-sm">
              · {formatRelativeTime(lastMessageAt)}
            </span>
          </span>
          <span
            className={cn(
              'block truncate text-sm',
              unread ? 'text-foreground font-semibold' : 'text-muted-foreground',
            )}
          >
            {about}
          </span>
        </span>
        {unread ? (
          <span className="bg-primary size-2.5 shrink-0 rounded-full" aria-label="Unread" />
        ) : null}
      </Link>
    </li>
  );
}
