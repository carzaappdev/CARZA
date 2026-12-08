import { z } from 'zod';
import { sendNotificationEmail } from '@/lib/notification-email';
import { sendNotificationPush } from '@/lib/push';

const bodySchema = z.object({ notification_id: z.guid() });

/**
 * Called by the database (pg_net) right after a notification is created, to deliver it outside the
 * app: a push to the owner's devices and, for the kinds that get one, an email. Needs no secret: each
 * only ever sends a stored, fresh, unread notification to its own owner, at most once (see
 * sendNotificationPush and sendNotificationEmail), so calling it again or with a guessed id does
 * nothing.
 */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const push = await sendNotificationPush(parsed.data.notification_id);
  const email = await sendNotificationEmail(parsed.data.notification_id, push.sent > 0);
  return Response.json({ ...push, ...email });
}
