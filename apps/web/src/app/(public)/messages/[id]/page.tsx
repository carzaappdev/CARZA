import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon, StoreIcon, WrenchIcon } from 'lucide-react';
import { z } from 'zod';
import { getConversation, getDealerThread, getServiceThread } from '@carza/db';
import { formatPrice } from '@carza/shared';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Conversation } from '@/components/messages/conversation';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { UnblockButton } from '@/components/safety/unblock-button';
import { requireUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Messages' };

type Props = { params: Promise<{ id: string }> };

export default async function ConversationPage({ params }: Props) {
  const { id } = await params;
  const user = await requireUser(`/messages/${id}`);
  if (!z.guid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const conversation = await getConversation(supabase, id, user.id);
  if (!conversation) {
    // Not a direct message: perhaps this member's thread with a dealer or a service shop (full app
    // only).
    if (!FULL_EXPERIENCE) notFound();
    const thread = await getDealerThread(supabase, id, user.id);
    if (thread) return <DealerThreadView thread={thread} viewerId={user.id} />;
    const shopThread = await getServiceThread(supabase, id);
    if (!shopThread) notFound();
    return <ServiceThreadView thread={shopThread} viewerId={user.id} />;
  }
  const { other } = conversation;

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col sm:border-x">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-14 z-30 flex items-center gap-1 border-b px-1 py-1.5 backdrop-blur md:top-16">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="hover:bg-accent focus-visible:ring-ring/50 grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-6" aria-hidden />
        </Link>
        <Link
          href={`/u/${other.username}`}
          className="hover:bg-accent/50 focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 outline-none focus-visible:ring-[3px]"
        >
          <UserAvatar
            name={other.display_name}
            path={other.avatar_path}
            badge={other.badge}
            className="size-9"
          />
          <span className="min-w-0">
            <span className="block truncate text-[15px] leading-tight font-semibold">
              {other.display_name}
            </span>
            <span className="text-muted-foreground block truncate text-sm leading-tight">
              @{other.username}
            </span>
          </span>
        </Link>
        {conversation.viewerBlocked ? null : (
          <SafetyMenu targetType="user" targetId={other.id} owner={other} viewerId={user.id} />
        )}
      </header>
      <Conversation
        key={conversation.id}
        conversationId={conversation.id}
        viewerId={user.id}
        other={other}
        initialMessages={conversation.messages}
        initialHasOlder={conversation.hasOlder}
        canSend={!conversation.viewerBlocked}
      />
      {conversation.viewerBlocked ? (
        <div className="bg-background sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] border-t px-4 py-4 md:bottom-0">
          <UnblockButton userId={other.id} username={other.username} />
        </div>
      ) : null}
    </div>
  );
}

/** A buyer's thread with a dealership about one car. The dealership's whole team answers as one. */
function DealerThreadView({
  thread,
  viewerId,
}: {
  thread: NonNullable<Awaited<ReturnType<typeof getDealerThread>>>;
  viewerId: string;
}) {
  const { dealership, car } = thread;
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col sm:border-x">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-14 z-30 flex items-center gap-1 border-b px-1 py-1.5 backdrop-blur md:top-16">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="hover:bg-accent focus-visible:ring-ring/50 grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-6" aria-hidden />
        </Link>
        <Link
          href={`/dealers/${dealership.slug}` as Route}
          className="hover:bg-accent/50 focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 outline-none focus-visible:ring-[3px]"
        >
          <span className="bg-muted grid size-9 shrink-0 place-items-center rounded-full">
            <StoreIcon className="size-4" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] leading-tight font-semibold">
              {dealership.name}
            </span>
            <span className="text-muted-foreground block truncate text-sm leading-tight">
              {car?.title ?? 'Dealer'}
            </span>
          </span>
        </Link>
      </header>
      <Conversation
        key={thread.id}
        conversationId={thread.id}
        viewerId={viewerId}
        other={{
          id: dealership.id,
          username: dealership.slug,
          display_name: dealership.name,
          avatar_path: null,
          badge: null,
        }}
        initialMessages={thread.messages}
        initialHasOlder={thread.hasOlder}
        canSend
        // Nobody to block (the other side is a whole team), but anything they send can be reported.
        safety={{ reportOnly: 'the dealership' }}
        intro={
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-muted-foreground text-sm">
              Your conversation with the team at {dealership.name}
            </p>
            {car ? (
              <Link
                href={`/listings/${car.id}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 rounded-2xl border px-4 py-2.5 text-sm outline-none focus-visible:ring-[3px]"
              >
                <span className="block font-semibold">{car.title}</span>
                <span className="text-muted-foreground">{formatPrice(car.priceCents)}</span>
              </Link>
            ) : null}
          </div>
        }
      />
    </div>
  );
}

/** A member's thread with a service shop. The shop's whole team answers as one. */
function ServiceThreadView({
  thread,
  viewerId,
}: {
  thread: NonNullable<Awaited<ReturnType<typeof getServiceThread>>>;
  viewerId: string;
}) {
  const { shop } = thread;
  const title = (
    <>
      <span className="bg-muted grid size-9 shrink-0 place-items-center rounded-full">
        <WrenchIcon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[15px] leading-tight font-semibold">{shop.name}</span>
        <span className="text-muted-foreground block truncate text-sm leading-tight">
          Service shop
        </span>
      </span>
    </>
  );
  const titleClass = 'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1';
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col sm:border-x">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-14 z-30 flex items-center gap-1 border-b px-1 py-1.5 backdrop-blur md:top-16">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="hover:bg-accent focus-visible:ring-ring/50 grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon className="size-6" aria-hidden />
        </Link>
        {/* A shop that has paused its listing or lost its approval has no page to open. */}
        {thread.listed ? (
          <Link
            href={`/parts/services/shop/${shop.slug}` as Route}
            className={`hover:bg-accent/50 focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px] ${titleClass}`}
          >
            {title}
          </Link>
        ) : (
          <div className={titleClass}>{title}</div>
        )}
      </header>
      <Conversation
        key={thread.conversationId}
        conversationId={thread.conversationId}
        viewerId={viewerId}
        other={{
          id: shop.id,
          username: shop.slug,
          display_name: shop.name,
          avatar_path: null,
          badge: null,
        }}
        initialMessages={thread.messages}
        initialHasOlder={thread.hasOlder}
        // The database refuses a message to a shop that has lost its approval: say so instead.
        canSend={thread.open}
        // Nobody to block (the other side is a whole team), but anything they send can be reported.
        safety={{ reportOnly: 'the shop' }}
        intro={
          <p className="text-muted-foreground py-6 text-center text-sm">
            Your conversation with the team at {shop.name}
          </p>
        }
      />
      {thread.open ? null : (
        <p className="bg-background text-muted-foreground sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] border-t px-4 py-4 text-center text-sm md:bottom-0">
          {shop.name} isn’t taking messages on Carza right now.
        </p>
      )}
    </div>
  );
}
