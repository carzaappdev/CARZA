import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { SendIcon, StoreIcon } from 'lucide-react';
import { getDealerThreads, getInbox } from '@carza/db';
import { formatRelativeTime } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Messages' };

export default async function MessagesPage() {
  const user = await requireUser('/messages');
  const supabase = await createClient();
  const [threads, dealerThreads] = await Promise.all([
    getInbox(supabase, user.id),
    // Conversations with dealers about their cars: part of the Marketplace, so the full app only.
    FULL_EXPERIENCE ? getDealerThreads(supabase, user.id) : [],
  ]);

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <h1 className="font-display border-b px-4 py-4 text-xl font-bold tracking-tight">Messages</h1>
      {dealerThreads.length ? (
        <section aria-labelledby="dealer-threads">
          <h2
            id="dealer-threads"
            className="text-muted-foreground bg-muted/40 border-b px-4 py-2 text-xs font-bold tracking-wide uppercase"
          >
            Dealers
          </h2>
          <ul>
            {dealerThreads.map((t) => (
              <li key={t.conversationId} className="border-b">
                <Link
                  href={`/messages/${t.conversationId}` as Route}
                  className="hover:bg-accent/50 focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
                >
                  <span className="bg-muted grid size-12 shrink-0 place-items-center rounded-full">
                    <StoreIcon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                      <span className={cn('truncate text-[15px]', t.unread && 'font-bold')}>
                        {t.dealership.name}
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
                      {t.car?.title ?? 'A car that is no longer listed'}
                    </span>
                  </span>
                  {t.unread ? (
                    <span
                      className="bg-primary size-2.5 shrink-0 rounded-full"
                      aria-label="Unread"
                    />
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
          {threads.length ? (
            <h2 className="text-muted-foreground bg-muted/40 border-b px-4 py-2 text-xs font-bold tracking-wide uppercase">
              People
            </h2>
          ) : null}
        </section>
      ) : null}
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
      ) : dealerThreads.length ? null : (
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
