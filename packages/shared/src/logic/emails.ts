import type { DealerRole, NotificationType } from '../constants/enums';
import {
  describeNotification,
  MARKETPLACE_NOTIFICATION_TYPES,
  type NotificationData,
} from './notifications';

/**
 * The notifications that are also emailed. Mirrors private.is_email_notification() in the database,
 * which decides whether the app is asked to deliver one at all.
 */
export const EMAIL_NOTIFICATION_TYPES = [
  ...MARKETPLACE_NOTIFICATION_TYPES,
  'report_received',
  'removal_requested',
] as const satisfies readonly NotificationType[];

/**
 * About the account itself: sent whatever the person chose for activity emails. So are the alerts for
 * Carza's admins (reports, applications): they are an admin's work, not their activity.
 */
export const ACCOUNT_EMAIL_TYPES: readonly NotificationType[] = [
  'dealership_verified',
  'dealership_needs_info',
  'dealership_rejected',
  'dealership_suspended',
  'shop_approved',
  'shop_needs_info',
  'shop_declined',
  'shop_suspended',
  'report_received',
  'application_received',
  'removal_requested',
];

export const isAccountEmail = (type: NotificationType) => ACCOUNT_EMAIL_TYPES.includes(type);

/** An email before it is laid out: plain words, and at most one button. */
export type EmailContent = {
  subject: string;
  heading: string;
  lines: string[];
  /** Where the button goes: a path on Carza, or (invitations) a full link. */
  action: { label: string; href: string } | null;
  /**
   * The last line: why this person is getting the email, and what they can do about it. Every email
   * says its own: there is no line that is true of them all.
   */
  footer: string;
};

/** How an activity email (a message, a test drive) ends: it can be turned off. */
const ACTIVITY_FOOTER =
  'You’re getting this because of your activity on CARZA. You can turn activity emails off in Settings.';
/** An account email is sent whatever the person chose, so it must not end by saying it can be turned off. */
const ACCOUNT_FOOTER =
  'You’re getting this because it’s about your business’s application or account on CARZA. These emails are sent even if you’ve turned activity emails off.';
/** The alerts for Carza's own admins, by where more of the same may be waiting. */
const adminFooter = (where: string) =>
  `You’re getting this because you’re an admin of CARZA. It’s sent once an hour at most, so there may be more in ${where}.`;
const ADMIN_FOOTERS: Partial<Record<NotificationType, string>> = {
  report_received: adminFooter('Reports'),
  application_received: adminFooter('Dealer applications and Shop applications'),
  removal_requested: adminFooter('Reports'),
};

const SUBJECTS: Partial<Record<NotificationType, (data: NotificationData) => string>> = {
  dealership_verified: (d) => `${d.dealership_name ?? 'Your dealership'} is approved on CARZA`,
  dealership_needs_info: () => 'CARZA needs more information about your dealership',
  dealership_rejected: () => 'About your CARZA dealership application',
  dealership_suspended: () => 'Your CARZA dealership has been suspended',
  new_message: (d) => MESSAGE_EMAILS[d.kind === 'service' ? 'shop' : 'dealer'][side(d)].subject,
  test_drive_requested: () => 'New test drive request on CARZA',
  test_drive_confirmed: (d) =>
    d.rescheduled ? 'Your test drive has a new time' : 'Your test drive is confirmed',
  test_drive_declined: () => 'About your test drive request',
  test_drive_cancelled: () => 'A test drive was cancelled',
  shop_approved: (d) => `${d.dealership_name ?? 'Your shop'} is approved on CARZA`,
  shop_needs_info: () => 'CARZA needs more information about your shop',
  shop_declined: () => 'About your CARZA shop application',
  shop_suspended: () => 'Your CARZA shop has been suspended',
  report_received: () => 'A member reported something on CARZA',
  application_received: (d) =>
    d.step === 'applied' ? 'A business applied to join CARZA' : 'News about a CARZA application',
  removal_requested: () => 'Someone asked CARZA to take down an image',
};

const side = (d: NotificationData) => (d.to_dealer ? 'team' : 'member');

/**
 * A message email says only that there is one. The sender's name and words stay in the app: they are
 * whatever that person typed, and this goes out from Carza's own address, often to a whole team. A
 * dealer can be the one who writes first (to a buyer who asked for a test drive).
 */
const MESSAGE_EMAILS = {
  dealer: {
    team: {
      subject: 'A buyer sent you a message on CARZA',
      text: 'A buyer sent your dealership a message on CARZA. Open Dealer Tools to read and answer it.',
    },
    member: {
      subject: 'A dealer sent you a message on CARZA',
      text: 'A dealer sent you a message on CARZA. Open the conversation to read it.',
    },
  },
  shop: {
    team: {
      subject: 'A member sent your shop a message on CARZA',
      text: 'A member sent your shop a message on CARZA. Open your shop’s messages to read and answer it.',
    },
    member: {
      subject: 'A shop replied to you on CARZA',
      text: 'A shop replied to your message on CARZA. Open the conversation to read it.',
    },
  },
} as const;

const actionLabel = (href: string) => {
  if (/^\/(dealer|service-shop|parts-shop)\/application/.test(href)) return 'View your application';
  if (/^\/dealer\/[^/]+\/service\/messages/.test(href)) return 'Open your messages';
  if (href.startsWith('/dealer')) return 'Open Dealer Tools';
  if (href.startsWith('/service-shop')) return 'Open Service Tools';
  if (href.startsWith('/parts-shop')) return 'Open Parts Tools';
  if (href.startsWith('/messages')) return 'Open the conversation';
  if (href.startsWith('/account/test-drives')) return 'View your test drive';
  if (href === '/account/reports') return 'Open Reports';
  if (/^\/account\/(dealer|shop)-applications/.test(href)) return 'Open the application';
  return 'Open CARZA';
};

/**
 * The email for a notification: the same words as the in-app list (so the two can't disagree), under a
 * subject line, with a button to the same place. Messages are the exception: see below. So is the name
 * of a business that applied: nobody has checked it yet. Null for notifications that aren't emailed.
 */
export function describeNotificationEmail(
  type: NotificationType,
  data: NotificationData,
): (EmailContent & { dedupeKey: string | null }) | null {
  const subject = SUBJECTS[type]?.(data);
  // Direct messages between members are never emailed: only a conversation with a business.
  if (!subject || (type === 'new_message' && !data.dealership_id)) return null;
  const described = describeNotification(
    type,
    type === 'application_received' ? { ...data, dealership_name: undefined } : data,
    null,
  );
  if (!described) return null;
  const text =
    type === 'new_message'
      ? MESSAGE_EMAILS[data.kind === 'service' ? 'shop' : 'dealer'][side(data)].text
      : described.text;
  return {
    subject,
    heading: subject,
    lines: [text],
    action: { label: actionLabel(described.href), href: described.href },
    footer: ADMIN_FOOTERS[type] ?? (isAccountEmail(type) ? ACCOUNT_FOOTER : ACTIVITY_FOOTER),
    // A busy conversation is one email an hour, not one a message. All the reports together are, too,
    // and all the applications.
    dedupeKey:
      type === 'new_message' && data.conversation_id
        ? `new_message:${data.conversation_id}`
        : ADMIN_FOOTERS[type]
          ? type
          : null,
  };
}

/**
 * The email that carries a team invitation link to the invited address. It names the business (a
 * name Carza approved), what its tools are called ("Dealer Tools" unless said otherwise) and nothing a
 * member typed: an invitation goes to an address of the inviter's choosing, so it must not be able to
 * carry anyone's own words.
 */
export function invitationEmail(invite: {
  dealershipName: string;
  role: DealerRole;
  link: string;
  tools?: string;
}): EmailContent {
  const role = invite.role === 'admin' ? 'an admin' : 'staff';
  return {
    subject: `You’re invited to join ${invite.dealershipName} on CARZA`,
    heading: `Join ${invite.dealershipName}`,
    lines: [
      `You’ve been invited to work in ${invite.dealershipName}’s CARZA ${invite.tools ?? 'Dealer Tools'} as ${role}.`,
      'The link works once, for 7 days, and only when you are logged in to CARZA with this email address. If you don’t have an account yet, create one with this address first.',
      'If you weren’t expecting this, you can ignore this email: nothing happens unless you accept.',
    ],
    action: { label: 'Accept invitation', href: invite.link },
    // The address may have no account and no activity on Carza: say whose doing this is.
    footer: `You’re getting this because someone at ${invite.dealershipName} invited this email address to their team on CARZA.`,
  };
}
