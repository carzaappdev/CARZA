import { z } from 'zod';
import {
  REPORT_REASONS,
  REPORT_TARGETS,
  type NOTIFICATION_TYPES,
  type ReportTarget,
} from '../constants/enums';
import { REMOVAL_HOURS } from '../schemas/removal';
import { reportReasonsFor } from '../schemas/safety';
import { SHOP_KINDS } from '../schemas/shop';
import { formatTestDriveTime } from './dealer-leads';

type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** The notifications the launch app shows. Marketplace and dealer ones are added in the full app. */
export const SOCIAL_NOTIFICATION_TYPES = [
  'new_follower',
  'post_like',
  'post_reply',
  'mention',
  'reel_like',
  'reel_comment',
  'event_rsvp',
  'event_reminder',
  'event_cancelled',
  'event_updated',
  'event_invite',
] as const satisfies readonly NotificationType[];

/**
 * Marketplace and business notifications: a dealer's or a shop's reply (or, for their staff, a
 * member's message), test drives, Carza's decisions on a dealership or a shop, and (for Carza's admins)
 * the applications to decide on. Shown in the full app only.
 */
export const MARKETPLACE_NOTIFICATION_TYPES = [
  'new_message',
  'test_drive_requested',
  'test_drive_confirmed',
  'test_drive_declined',
  'test_drive_cancelled',
  'dealership_verified',
  'dealership_rejected',
  'dealership_needs_info',
  'dealership_suspended',
  'shop_approved',
  'shop_needs_info',
  'shop_declined',
  'shop_suspended',
  'application_received',
] as const satisfies readonly NotificationType[];

/** What this build lists and counts. The alerts about safety, for Carza's admins, are in every build. */
export const visibleNotificationTypes = (fullExperience: boolean): NotificationType[] => [
  ...SOCIAL_NOTIFICATION_TYPES,
  'report_received',
  'removal_requested',
  ...(fullExperience ? MARKETPLACE_NOTIFICATION_TYPES : []),
];

/** A moment, as the database writes one: "2026-12-26T22:30:00+00:00". */
const moment = z.iso.datetime({ offset: true });

/** The `data` the database writes on notifications. Anything unexpected is dropped. */
export const notificationDataSchema = z
  .object({
    actor_id: z.guid().optional(),
    post_id: z.guid().optional(),
    parent_id: z.guid().optional(),
    reel_id: z.guid().optional(),
    event_id: z.guid().optional(),
    count: z.int().min(1).optional(),
    snippet: z.string().max(200).optional(),
    // Marketplace and dealer notifications.
    conversation_id: z.guid().optional(),
    listing_id: z.guid().nullable().optional(),
    dealership_id: z.guid().nullable().optional(),
    dealership_name: z.string().max(100).optional(),
    sender_name: z.string().max(100).optional(),
    preview: z.string().max(100).optional(),
    test_drive_id: z.guid().optional(),
    /** True when the recipient is on the dealership's staff, false for the buyer. */
    to_dealer: z.boolean().optional(),
    rescheduled: z.boolean().optional(),
    // A test drive: the car (year, make and model), and when, in the dealership's own time zone. For the
    // dealership's team, `actor_id` is the buyer.
    car: z.string().max(120).optional().catch(undefined),
    proposed_times: z.array(moment).optional().catch(undefined),
    confirmed_time: moment.optional().catch(undefined),
    time_zone: z.string().max(64).optional().catch(undefined),
    /** A shop's own notifications and conversations: which kind of shop it is about. */
    kind: z.enum(SHOP_KINDS).optional(),
    // A report, for Carza's admins.
    target_type: z.enum(REPORT_TARGETS).optional(),
    reason: z.enum(REPORT_REASONS).optional(),
    /** An application, for Carza's admins: new, its first document, or what Carza asked for. */
    step: z.enum(['applied', 'documents', 'answered']).optional().catch(undefined),
  })
  .catch({});
export type NotificationData = z.infer<typeof notificationDataSchema>;

/** What a member can report, as a report alert names it. */
const REPORTED_THING: Record<ReportTarget, string> = {
  post: 'a post',
  reel: 'a reel',
  event: 'an event',
  user: 'an account',
  message: 'a message',
  listing: 'a car for sale',
  dealership: 'a dealership',
  service_shop: 'a service shop',
  parts_shop: 'a parts shop',
  part_review: 'a part review',
};

/**
 * What a notification says (after the actor's name, when there is one) and where it opens.
 * Null for types the social app doesn't show (marketplace ones).
 */
export function describeNotification(
  type: NotificationType,
  data: NotificationData,
  actor: { username: string } | null,
): { text: string; href: string } | null {
  const others = (data.count ?? 1) - 1;
  const andOthers = others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : '';
  const quote = data.snippet ? `: “${data.snippet}”` : '';
  switch (type) {
    case 'new_follower':
      return actor ? { text: 'started following you', href: `/u/${actor.username}` } : null;
    case 'post_like':
      return data.post_id
        ? { text: `${andOthers} liked your post${quote}`.trimStart(), href: `/p/${data.post_id}` }
        : null;
    case 'reel_like':
      return data.reel_id
        ? {
            text: `${andOthers} liked your reel${quote}`.trimStart(),
            href: `/reels/${data.reel_id}`,
          }
        : null;
    case 'post_reply':
      return data.parent_id ? { text: `replied${quote}`, href: `/p/${data.parent_id}` } : null;
    case 'mention':
      return data.post_id ? { text: `mentioned you${quote}`, href: `/p/${data.post_id}` } : null;
    case 'reel_comment':
      return data.reel_id
        ? { text: `commented on your reel${quote}`, href: `/reels/${data.reel_id}` }
        : null;
    case 'event_rsvp':
      return data.event_id
        ? { text: `is going to ${data.snippet ?? 'your event'}`, href: `/events/${data.event_id}` }
        : null;
    case 'event_reminder':
      return data.event_id
        ? {
            text: `${data.snippet ?? 'Your event'} starts soon. See you there!`,
            href: `/events/${data.event_id}`,
          }
        : null;
    case 'event_cancelled':
      return data.event_id
        ? {
            text: `cancelled ${data.snippet ?? 'an event you were going to'}`,
            href: `/events/${data.event_id}`,
          }
        : null;
    case 'event_updated':
      return data.event_id
        ? {
            text: `changed the time or place of ${data.snippet ?? 'an event you’re going to'}`,
            href: `/events/${data.event_id}`,
          }
        : null;
    case 'event_invite':
      return data.event_id
        ? {
            text: `invited you to ${data.snippet ?? 'a private event'}`,
            href: `/events/${data.event_id}`,
          }
        : null;
    // --- Marketplace and dealer notifications (no actor: the text stands alone).
    case 'new_message':
      // Only conversations with a business: direct messages have their own inbox and badge.
      if (!data.conversation_id || !data.dealership_id) return null;
      return {
        text: `${data.sender_name ?? 'Someone'}: “${data.preview ?? ''}”`,
        href: data.to_dealer
          ? `/dealer/${data.dealership_id}/${data.kind === 'service' ? 'service/messages' : 'leads'}/${data.conversation_id}`
          : `/messages/${data.conversation_id}`,
      };
    case 'test_drive_requested':
    case 'test_drive_confirmed':
    case 'test_drive_declined':
    case 'test_drive_cancelled':
      return describeTestDrive(type, data, actor);
    case 'dealership_verified':
      return {
        text: `${data.dealership_name ?? 'Your dealership'} is approved. Dealer Tools are open.`,
        href: '/dealer',
      };
    case 'dealership_needs_info':
      return {
        text: `CARZA needs more information about ${data.dealership_name ?? 'your dealership'}.`,
        href: '/dealer/application',
      };
    case 'dealership_rejected':
      return {
        text: `The application for ${data.dealership_name ?? 'your dealership'} was declined.`,
        href: '/dealer/application',
      };
    case 'dealership_suspended':
      return {
        text: `${data.dealership_name ?? 'Your dealership'} has been suspended.`,
        href: '/dealer/application',
      };
    case 'shop_approved':
    case 'shop_needs_info':
    case 'shop_declined':
    case 'shop_suspended':
      return describeShopDecision(type, data);
    case 'report_received': {
      const { target_type: target, reason } = data;
      if (!target) return null;
      const why = reportReasonsFor(target).find(([value]) => value === reason)?.[1];
      return {
        text: `A member reported ${REPORTED_THING[target]}${why ? `: ${why}` : ''}`,
        href: '/account/reports',
      };
    }
    case 'removal_requested':
      return {
        text: `Someone asked CARZA to take down an intimate image. It has to be down within ${REMOVAL_HOURS} hours.`,
        href: '/account/reports',
      };
    case 'application_received': {
      if (!data.dealership_id) return null;
      const applicant = data.dealership_name ?? 'A business';
      const what = data.kind ? `${data.kind} shop` : 'dealership';
      return {
        text:
          data.step === 'answered'
            ? `${applicant} answered what CARZA asked about its ${what} application.`
            : data.step === 'documents'
              ? `${applicant} added documents to its ${what} application.`
              : `${applicant} applied as a ${what}.`,
        href: data.kind
          ? `/account/shop-applications/${data.kind}/${data.dealership_id}`
          : `/account/dealer-applications/${data.dealership_id}`,
      };
    }
    default:
      return null;
  }
}

/**
 * What happened to a test drive: who, which car and when, in the dealership's time with the zone named.
 * Alerts from before they carried all that (2026-12-23) say what they said then, and so does one about a
 * buyer whose account is gone.
 */
function describeTestDrive(
  type: Extract<NotificationType, `test_drive_${string}`>,
  data: NotificationData,
  actor: { username: string } | null,
): { text: string; href: string } | null {
  const { car, time_zone: zone } = data;
  const times = data.confirmed_time ? [data.confirmed_time] : (data.proposed_times ?? []);
  const when = zone ? times.map((t) => formatTestDriveTime(t, zone)).join(' · ') : '';
  const buyer = actor ? '' : 'A buyer ';
  const forDealer = data.dealership_id ? `/dealer/${data.dealership_id}/test-drives` : null;
  const mine = `Your test drive${car ? ` of the ${car}` : ''}${
    data.dealership_name ? ` at ${data.dealership_name}` : ''
  }`;
  const href = '/account/test-drives';
  switch (type) {
    case 'test_drive_requested':
      return forDealer
        ? {
            text: `${buyer}asked ${car ? `to test drive your ${car}` : 'for a test drive'}${when ? `: ${when}` : ''}.`,
            href: forDealer,
          }
        : null;
    case 'test_drive_confirmed':
      return {
        text: data.rescheduled
          ? `${mine} was moved to ${when || 'a new time'}.`
          : `${mine} is confirmed${when ? ` for ${when}` : ''}.`,
        href,
      };
    case 'test_drive_declined':
      return {
        text: `${data.dealership_name ?? 'The dealer'} couldn’t fit in your test drive${car ? ` of the ${car}` : ''}.`,
        href,
      };
    case 'test_drive_cancelled': {
      // Only one that had been agreed had a time.
      const on = data.confirmed_time && when ? ` on ${when}` : '';
      return data.to_dealer && forDealer
        ? {
            text: `${buyer}cancelled their test drive${car ? ` of your ${car}` : ''}${on}.`,
            href: forDealer,
          }
        : { text: `${mine}${on} was cancelled.`, href };
    }
    default:
      return null;
  }
}

/** Carza's decision on a service shop or a parts shop, for the shop's owner. */
function describeShopDecision(
  type: NotificationType,
  data: NotificationData,
): { text: string; href: string } | null {
  if (!data.kind) return null;
  const door = data.kind === 'service' ? '/service-shop' : '/parts-shop';
  const shop = data.dealership_name ?? 'Your shop';
  switch (type) {
    case 'shop_approved':
      return {
        text:
          data.kind === 'service'
            ? `${shop} is approved. Your listing is live in Services.`
            : `${shop} is approved. Your shop page is live.`,
        href: door,
      };
    case 'shop_needs_info':
      return {
        text: `CARZA needs more information about ${data.dealership_name ?? 'your shop'}.`,
        href: `${door}/application`,
      };
    case 'shop_declined':
      return {
        text: `The application for ${data.dealership_name ?? 'your shop'} was declined.`,
        href: `${door}/application`,
      };
    case 'shop_suspended':
      return { text: `${shop} has been suspended.`, href: `${door}/application` };
    default:
      return null;
  }
}

/** The switches in Settings → Notifications. Each one mutes or unmutes a group of push types. */
export const PUSH_CATEGORIES = [
  { key: 'follows', label: 'New followers', types: ['new_follower'] },
  { key: 'likes', label: 'Likes', types: ['post_like', 'reel_like'] },
  {
    key: 'conversation',
    label: 'Replies, comments and mentions',
    types: ['post_reply', 'reel_comment', 'mention'],
  },
  {
    key: 'events',
    label: 'Events: invites, RSVPs, reminders and cancellations',
    types: ['event_invite', 'event_rsvp', 'event_reminder', 'event_cancelled'],
  },
] as const satisfies readonly {
  key: string;
  label: string;
  types: readonly (typeof SOCIAL_NOTIFICATION_TYPES)[number][];
}[];

export type PushCategory = (typeof PUSH_CATEGORIES)[number]['key'];

export const pushPreferencesSchema = z.object({
  muted: z.array(z.enum(PUSH_CATEGORIES.map((c) => c.key) as [PushCategory, ...PushCategory[]])),
});

/** Category keys → the notification types to store as muted. */
export function mutedPushTypes(muted: readonly PushCategory[]): NotificationType[] {
  return PUSH_CATEGORIES.filter((c) => muted.includes(c.key)).flatMap((c) => [...c.types]);
}

/** Stored muted types → the categories that are switched off. */
export function mutedPushCategories(types: readonly string[]): PushCategory[] {
  return PUSH_CATEGORIES.filter((c) => c.types.some((t) => types.includes(t))).map((c) => c.key);
}

/** Where Apple takes the alerts for an iPhone with the Carza app: this, then the phone's own token. */
export const IPHONE_ENDPOINT = 'https://api.push.apple.com/3/device/';

/**
 * A device that gets a member's alerts, checked before it's saved: an iPhone with the Carza app, or a
 * browser's push subscription (PushSubscription.toJSON()).
 */
export const pushSubscriptionSchema = z.union([
  z.strictObject({
    endpoint: z.string().regex(/^https:\/\/api\.push\.apple\.com\/3\/device\/[0-9a-f]{64,200}$/),
  }),
  z.object({
    endpoint: z.url({ protocol: /^https$/ }).max(1000),
    keys: z.object({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/),
      auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}={0,2}$/),
    }),
  }),
]);

/**
 * The push alert for a notification: the same words as the in-app list, with the actor's name in
 * front. `tag` makes a newer alert about the same post, reel or event replace the older one. Report
 * alerts all have the same one: they open the same page.
 */
export function describePush(
  type: NotificationType,
  data: NotificationData,
  actor: { username: string; display_name: string } | null,
): { title: string; body: string; url: string; tag: string } | null {
  const described = describeNotification(type, data, actor);
  if (!described) return null;
  const subject =
    data.post_id ??
    data.reel_id ??
    data.event_id ??
    data.conversation_id ??
    data.test_drive_id ??
    data.dealership_id ??
    data.actor_id ??
    '';
  return {
    title: 'Carza',
    body: actor ? `${actor.display_name} ${described.text}` : described.text,
    url: described.href,
    tag: `${type}:${subject}`,
  };
}
