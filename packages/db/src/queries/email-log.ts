import type { Json } from '../database.types';
import type { Enums, TypedClient } from '../index';

// The record of every email the app tried to send, and the rules that keep it from sending too much.
// Everything that writes here needs the server's secret-key client: no signed-in user can write the
// log or claim a notification (RLS and column grants see to that), so none of this can be driven from
// a browser.

/**
 * How much one address can be sent, so a loop or an abuser can't turn Carza into a mail cannon. The
 * hourly and daily limits apply separately to account emails and to activity emails.
 */
export const EMAIL_LIMITS = {
  perHour: 20,
  perDay: 60,
  /** Emails about the same thing (one conversation, reports) to one address are sent once in this long. */
  dedupeMinutes: 60,
  /** An address that bounced or complained is left alone for this long. */
  suppressDays: 180,
  /** A notification older than this is too stale to email about. */
  maxAgeHours: 24,
} as const;

const before = (now: Date, minutes: number) =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

/** Counted towards the limits: what was sent, what would have been, and what is being sent now. */
const DELIVERED = ['sent', 'logged', 'queued'];

/**
 * Claims a notification for emailing. Succeeds once per notification, and only for one of `types`
 * that is still unread and less than a day old: so nothing is emailed twice however often the
 * dispatch route is called, and nobody is emailed about something they have already seen.
 */
export async function claimNotificationEmail(
  admin: TypedClient,
  notificationId: string,
  types: readonly Enums<'notification_type'>[],
  now: Date = new Date(),
): Promise<{ userId: string; type: Enums<'notification_type'>; data: Json } | null> {
  const { data, error } = await admin
    .from('notifications')
    .update({ emailed_at: now.toISOString() })
    .eq('id', notificationId)
    .is('emailed_at', null)
    .is('read_at', null)
    .in('type', [...types])
    .gt('created_at', before(now, EMAIL_LIMITS.maxAgeHours * 60))
    .select('user_id, type, data')
    .maybeSingle();
  if (error) throw error;
  return data && { userId: data.user_id, type: data.type, data: data.data };
}

export type EmailBlock = 'address bounced or complained' | 'rate limited' | 'already sent recently';

/**
 * Emails about the account itself: a team invitation, or Carza's decision on a dealership or a shop;
 * and a report alert, for Carza's admins. They have an allowance of their own, so a flood of activity (which anyone can cause by messaging a
 * dealer or a shop) can never use up the room for "your dealership has been suspended".
 */
const ACCOUNT_KINDS = [
  'dealer_invitation',
  'dealership_verified',
  'dealership_needs_info',
  'dealership_rejected',
  'dealership_suspended',
  'shop_approved',
  'shop_needs_info',
  'shop_declined',
  'shop_suspended',
  'report_received',
];

/** Why an email of this kind to this address should not be sent right now, or null if it may be. */
export async function emailBlockedReason(
  admin: TypedClient,
  email: { to: string; kind: string; dedupeKey?: string | null },
  now: Date = new Date(),
): Promise<EmailBlock | null> {
  const recent = (minutes: number) =>
    admin
      .from('email_log')
      .select('id', { count: 'exact', head: true })
      .eq('to_address', email.to)
      .gte('created_at', before(now, minutes));
  // Counted within the email's own class: account or activity.
  const sameClass = (minutes: number) => {
    const delivered = recent(minutes).in('status', DELIVERED);
    return ACCOUNT_KINDS.includes(email.kind)
      ? delivered.in('kind', ACCOUNT_KINDS)
      : delivered.not('kind', 'in', `(${ACCOUNT_KINDS.join(',')})`);
  };
  const [bad, hour, day, same] = await Promise.all([
    recent(EMAIL_LIMITS.suppressDays * 24 * 60).in('status', ['bounced', 'complained']),
    sameClass(60),
    sameClass(24 * 60),
    email.dedupeKey
      ? recent(EMAIL_LIMITS.dedupeMinutes).eq('dedupe_key', email.dedupeKey).in('status', DELIVERED)
      : Promise.resolve({ count: 0, error: null }),
  ]);
  for (const result of [bad, hour, day, same]) if (result.error) throw result.error;
  if ((bad.count ?? 0) > 0) return 'address bounced or complained';
  if ((hour.count ?? 0) >= EMAIL_LIMITS.perHour || (day.count ?? 0) >= EMAIL_LIMITS.perDay)
    return 'rate limited';
  return (same.count ?? 0) > 0 ? 'already sent recently' : null;
}

export type EmailLogEntry = {
  /** 'dealer_invitation', or the notification type the email is for. */
  kind: string;
  to: string;
  subject: string;
  userId?: string | null;
  dealershipId?: string | null;
  notificationId?: string | null;
  dedupeKey?: string | null;
};

const row = (entry: EmailLogEntry) => ({
  kind: entry.kind,
  to_address: entry.to,
  subject: entry.subject.slice(0, 200),
  user_id: entry.userId ?? null,
  dealership_id: entry.dealershipId ?? null,
  notification_id: entry.notificationId ?? null,
  dedupe_key: entry.dedupeKey ?? null,
});

/**
 * Opens a log entry for an email about to be sent and returns its id (the idempotency key to send it
 * under). If the address is blocked the skip is recorded instead and null comes back. Null too when
 * this notification already has its email: there is one per notification (a unique index).
 */
export async function openEmailLog(
  admin: TypedClient,
  entry: EmailLogEntry,
  now: Date = new Date(),
): Promise<string | null> {
  const blocked = await emailBlockedReason(admin, entry, now);
  const { data, error } = await admin
    .from('email_log')
    .insert(
      blocked
        ? { ...row(entry), status: 'skipped', last_error: blocked }
        : { ...row(entry), status: 'queued' },
    )
    .select('id')
    .maybeSingle();
  if (error) {
    // 23505: this notification's email is already on record.
    if (error.code === '23505') return null;
    throw error;
  }
  return blocked ? null : (data?.id ?? null);
}

/** What became of a queued email. */
export async function closeEmailLog(
  admin: TypedClient,
  id: string,
  outcome: {
    status: 'sent' | 'logged' | 'failed';
    provider: 'resend' | 'mock';
    providerId?: string | null;
    attempts: number;
    error?: string;
  },
  now: Date = new Date(),
) {
  const { error } = await admin
    .from('email_log')
    .update({
      status: outcome.status,
      provider: outcome.provider,
      provider_id: outcome.providerId ?? null,
      attempts: outcome.attempts,
      last_error: outcome.error?.slice(0, 300) ?? null,
      sent_at: outcome.status === 'sent' ? now.toISOString() : null,
    })
    .eq('id', id);
  if (error) throw error;
}

/**
 * Records what the provider later reported about an email it had accepted: undeliverable, or marked
 * as spam. Either stops further email to that address for a while (see emailBlockedReason). Returns
 * whether an email with that provider id was found.
 */
export async function markEmailOutcome(
  admin: TypedClient,
  providerId: string,
  status: 'bounced' | 'complained',
): Promise<boolean> {
  const { data, error } = await admin
    .from('email_log')
    .update({ status })
    .eq('provider_id', providerId)
    .in('status', ['sent', 'bounced'])
    .select('id');
  if (error) throw error;
  return data.length > 0;
}

/** The most recent emails, for Carza's admins looking into a delivery problem (RLS: admins only). */
export async function getEmailLog(client: TypedClient, limit = 100) {
  const { data, error } = await client
    .from('email_log')
    .select('id, kind, to_address, subject, status, provider, attempts, last_error, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data.map((e) => ({
    id: e.id,
    kind: e.kind,
    to: e.to_address,
    subject: e.subject,
    status: e.status,
    provider: e.provider,
    attempts: e.attempts,
    note: e.last_error,
    createdAt: e.created_at,
  }));
}
