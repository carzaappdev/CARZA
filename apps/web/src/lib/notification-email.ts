import 'server-only';
import { claimNotificationEmail } from '@carza/db';
import {
  EMAIL_NOTIFICATION_TYPES,
  describeNotificationEmail,
  isAccountEmail,
  notificationDataSchema,
} from '@carza/shared';
import { sendLoggedEmail } from '@/lib/email';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Emails the owner of one notification about it, if it is the kind that gets an email. Like the push
 * (see lib/push), the database calls this with no user session, so it uses the secret-key client and
 * first claims the notification (emailed_at, once, only while unread and under a day old): repeated
 * or forged calls can't email anything twice, or to anyone but the notification's own owner.
 *
 * `reachedByPush` is whether a push for it just reached one of their devices. Activity emails
 * (messages, test drives, offers) are for people the app couldn't reach, and can be switched off in
 * Settings. Emails about the account itself (Carza's decision on a dealership) always go.
 */
export async function sendNotificationEmail(notificationId: string, reachedByPush: boolean) {
  try {
    return await emailNotification(notificationId, reachedByPush);
  } catch (e) {
    // Email is best effort and must never take the push (already sent by now) down with it.
    console.error('sendNotificationEmail failed', { notificationId, error: String(e) });
    return { emailed: false };
  }
}

async function emailNotification(notificationId: string, reachedByPush: boolean) {
  const admin = createAdminClient();
  if (!admin) return { emailed: false };
  const claimed = await claimNotificationEmail(admin, notificationId, EMAIL_NOTIFICATION_TYPES);
  if (!claimed) return { emailed: false };

  const data = notificationDataSchema.parse(claimed.data);
  const content = describeNotificationEmail(claimed.type, data);
  if (!content) return { emailed: false };
  const account = isAccountEmail(claimed.type);
  if (!account && reachedByPush) return { emailed: false };

  const [{ data: prefs }, { data: owner }] = await Promise.all([
    admin.from('profile_private').select('email_off').eq('user_id', claimed.userId).maybeSingle(),
    admin.auth.admin.getUserById(claimed.userId),
  ]);
  const to = owner.user?.email_confirmed_at ? owner.user.email : null;
  if (!to || (!account && prefs?.email_off)) return { emailed: false };

  const { dedupeKey, ...email } = content;
  const outcome = await sendLoggedEmail(admin, {
    kind: claimed.type,
    to,
    content: email,
    userId: claimed.userId,
    dealershipId: data.dealership_id ?? null,
    notificationId,
    dedupeKey,
  });
  return { emailed: outcome === 'sent' };
}
