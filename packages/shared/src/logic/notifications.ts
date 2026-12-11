import { z } from 'zod';
import type { NOTIFICATION_TYPES } from '../constants/enums';
import { SHOP_KINDS } from '../schemas/shop';
import { formatPrice } from './format';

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
] as const satisfies readonly NotificationType[];

/**
 * Marketplace and business notifications: a dealer's or a shop's reply (or, for their staff, a
 * member's message), test drives, offers, and Carza's decisions on a dealership or a shop. Shown in
 * the full app only.
 */
export const MARKETPLACE_NOTIFICATION_TYPES = [
  'new_message',
  'test_drive_requested',
  'test_drive_confirmed',
  'test_drive_declined',
  'test_drive_cancelled',
  'offer_received',
  'offer_accepted',
  'offer_countered',
  'offer_declined',
  'offer_withdrawn',
  'dealership_verified',
  'dealership_rejected',
  'dealership_needs_info',
  'dealership_suspended',
  'shop_approved',
  'shop_needs_info',
  'shop_declined',
  'shop_suspended',
] as const satisfies readonly NotificationType[];

/** Which notifications this build lists and counts. */
export const visibleNotificationTypes = (fullExperience: boolean): NotificationType[] =>
  fullExperience
    ? [...SOCIAL_NOTIFICATION_TYPES, ...MARKETPLACE_NOTIFICATION_TYPES]
    : [...SOCIAL_NOTIFICATION_TYPES];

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
    offer_id: z.guid().optional(),
    amount_cents: z.int().positive().optional(),
    /** The car an offer is about: "2024 Ferrari 296 GTB". */
    vehicle: z.string().max(100).optional(),
    /** Why an offer was closed without the dealer declining it. */
    reason: z.enum(['sold', 'removed']).optional(),
    /** A shop's own notifications and conversations: which kind of shop it is about. */
    kind: z.enum(SHOP_KINDS).optional(),
  })
  .catch({});
export type NotificationData = z.infer<typeof notificationDataSchema>;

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
      return data.dealership_id
        ? {
            text: 'A buyer asked for a test drive.',
            href: `/dealer/${data.dealership_id}/test-drives`,
          }
        : null;
    case 'test_drive_confirmed':
      return {
        text: data.rescheduled
          ? 'Your test drive was moved to a new time.'
          : 'Your test drive is confirmed.',
        href: '/account/test-drives',
      };
    case 'test_drive_declined':
      return { text: 'The dealer couldn’t fit in your test drive.', href: '/account/test-drives' };
    case 'test_drive_cancelled':
      return data.to_dealer && data.dealership_id
        ? {
            text: 'A buyer cancelled their test drive.',
            href: `/dealer/${data.dealership_id}/test-drives`,
          }
        : { text: 'Your test drive was cancelled.', href: '/account/test-drives' };
    case 'offer_received':
    case 'offer_withdrawn':
    case 'offer_accepted':
    case 'offer_countered':
    case 'offer_declined':
      return describeOffer(type, data);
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

/** Offers: staff are sent to the dealership's offers, buyers to their own. */
function describeOffer(
  type: NotificationType,
  data: NotificationData,
): { text: string; href: string } | null {
  const car = data.vehicle ? `the ${data.vehicle}` : 'a car';
  const amount = data.amount_cents ? ` of ${formatPrice(data.amount_cents)}` : '';
  if (data.to_dealer) {
    if (!data.dealership_id) return null;
    const href = `/dealer/${data.dealership_id}/activity`;
    if (type === 'offer_received') return { text: `New offer${amount} on ${car}.`, href };
    if (type === 'offer_accepted')
      return { text: `The buyer accepted your counteroffer${amount} on ${car}.`, href };
    if (type === 'offer_withdrawn')
      return { text: `A buyer withdrew their offer on ${car}.`, href };
    return null;
  }
  const href = '/account/offers';
  if (type === 'offer_accepted')
    return { text: `Your offer${amount} on ${car} was accepted.`, href };
  if (type === 'offer_countered')
    return { text: `The dealer made a counteroffer${amount} on ${car}.`, href };
  if (type === 'offer_declined') {
    const sentence = car.charAt(0).toUpperCase() + car.slice(1);
    if (data.reason === 'sold')
      return { text: `${sentence} has been sold. Your offer is closed.`, href };
    if (data.reason === 'removed')
      return { text: `${sentence} is no longer for sale. Your offer is closed.`, href };
    return { text: `The dealer declined your offer on ${car}.`, href };
  }
  return null;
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
    label: 'Events: RSVPs, reminders and cancellations',
    types: ['event_rsvp', 'event_reminder', 'event_cancelled'],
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

/** A browser push subscription (PushSubscription.toJSON()), checked before it's saved. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}={0,2}$/),
  }),
});

/**
 * The push alert for a notification: the same words as the in-app list, with the actor's name in
 * front. `tag` makes a newer alert about the same post, reel or event replace the older one.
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
    data.offer_id ??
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
