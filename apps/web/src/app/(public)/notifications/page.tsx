import type { Metadata, Route } from 'next';
import Link from 'next/link';
import {
  BellIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarCogIcon,
  CalendarHeartIcon,
  CalendarXIcon,
  CarFrontIcon,
  FlagIcon,
  HeartIcon,
  ImageOffIcon,
  type LucideIcon,
  MessageCircleIcon,
  AtSignIcon,
  StoreIcon,
  UserPlusIcon,
  WrenchIcon,
} from 'lucide-react';
import { getNotifications, type NotificationView } from '@carza/db';
import { describeNotification, formatRelativeTime, visibleNotificationTypes } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { UserAvatar } from '@/components/feed/user-avatar';
import { MarkNotificationsRead } from '@/components/notifications/mark-read';
import { PushPrompt } from '@/components/pwa/push-prompt';
import { requireUser, signedInUntilClose } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { vapidPublicKey } from '@/lib/push';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Notifications' };

const ICONS: Partial<Record<NotificationView['type'], [LucideIcon, string]>> = {
  new_follower: [UserPlusIcon, 'bg-violet-500'],
  post_like: [HeartIcon, 'bg-rose-500'],
  reel_like: [HeartIcon, 'bg-rose-500'],
  post_reply: [MessageCircleIcon, 'bg-sky-500'],
  reel_comment: [MessageCircleIcon, 'bg-sky-500'],
  mention: [AtSignIcon, 'bg-emerald-500'],
  event_rsvp: [CalendarCheckIcon, 'bg-amber-500'],
  event_reminder: [CalendarClockIcon, 'bg-amber-500'],
  event_cancelled: [CalendarXIcon, 'bg-zinc-500'],
  event_updated: [CalendarCogIcon, 'bg-amber-500'],
  event_invite: [CalendarHeartIcon, 'bg-amber-500'],
  new_message: [MessageCircleIcon, 'bg-sky-500'],
  test_drive_requested: [CarFrontIcon, 'bg-emerald-500'],
  test_drive_confirmed: [CarFrontIcon, 'bg-emerald-500'],
  test_drive_declined: [CarFrontIcon, 'bg-zinc-500'],
  test_drive_cancelled: [CarFrontIcon, 'bg-zinc-500'],
  dealership_verified: [StoreIcon, 'bg-emerald-500'],
  dealership_needs_info: [StoreIcon, 'bg-amber-500'],
  dealership_rejected: [StoreIcon, 'bg-zinc-500'],
  dealership_suspended: [StoreIcon, 'bg-zinc-500'],
  shop_approved: [WrenchIcon, 'bg-emerald-500'],
  shop_needs_info: [WrenchIcon, 'bg-amber-500'],
  shop_declined: [WrenchIcon, 'bg-zinc-500'],
  shop_suspended: [WrenchIcon, 'bg-zinc-500'],
  report_received: [FlagIcon, 'bg-rose-500'],
  application_received: [StoreIcon, 'bg-amber-500'],
  removal_requested: [ImageOffIcon, 'bg-rose-500'],
};

export default async function NotificationsPage() {
  await requireUser('/notifications');
  const [notifications, publicKey, untilClose] = await Promise.all([
    getNotifications(await createClient(), visibleNotificationTypes(FULL_EXPERIENCE)),
    vapidPublicKey(),
    signedInUntilClose(),
  ]);
  const items = notifications.flatMap((n) => {
    const described = describeNotification(n.type, n.data, n.actor);
    return described ? [{ ...n, ...described }] : [];
  });
  const hasUnread = items.some((n) => !n.read);

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      <h1 className="font-display border-b px-4 py-4 text-xl font-bold tracking-tight">
        Notifications
      </h1>
      {untilClose ? null : <PushPrompt publicKey={publicKey} />}
      {hasUnread ? <MarkNotificationsRead /> : null}
      {items.length ? (
        <ul>
          {items.map((n) => {
            const [Icon, tint] = ICONS[n.type] ?? [BellIcon, 'bg-zinc-500'];
            return (
              <li key={n.id} className="border-b">
                <Link
                  href={n.href as Route}
                  className={cn(
                    'hover:bg-accent/50 focus-visible:ring-ring/50 flex gap-3 px-4 py-3.5 outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
                    !n.read && 'bg-primary/[0.04]',
                  )}
                >
                  <span className="relative size-10 shrink-0 self-start">
                    {n.actor ? (
                      <UserAvatar
                        name={n.actor.display_name}
                        path={n.actor.avatar_path}
                        badge={n.actor.badge}
                        className="size-10"
                      />
                    ) : (
                      <span className="bg-muted grid size-10 place-items-center rounded-full">
                        <Icon className="text-muted-foreground size-5" aria-hidden />
                      </span>
                    )}
                    {/* What happened, on the picture's bottom left: the bottom right is the verified badge's. */}
                    {n.actor ? (
                      <span
                        className={cn(
                          'ring-background absolute -bottom-1 -left-1 grid size-5 place-items-center rounded-full text-white ring-2',
                          tint,
                        )}
                      >
                        <Icon className="size-3 fill-current" aria-hidden />
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 text-[15px] leading-snug">
                    {n.actor ? (
                      <span className="font-semibold">{n.actor.display_name} </span>
                    ) : null}
                    <span className="break-words">{n.text}</span>
                    <span className="text-muted-foreground block text-sm">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </span>
                  {!n.read ? (
                    <span
                      className="bg-primary mt-2 size-2 shrink-0 rounded-full"
                      aria-label="New"
                    />
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="p-4">
          <EmptyState
            Icon={BellIcon}
            title="Nothing yet"
            body="When people follow you, like or reply to your posts, or RSVP to your events, you’ll see it here."
          />
        </div>
      )}
    </div>
  );
}
