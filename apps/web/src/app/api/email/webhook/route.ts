import { z } from 'zod';
import { markEmailOutcome } from '@carza/db';
import { serverEnv } from '@/env/server';
import { verifyWebhook } from '@/lib/mail-core';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const eventSchema = z.object({
  type: z.string().max(60),
  data: z.object({ email_id: z.string().min(1).max(100) }),
});

const OUTCOMES: Record<string, 'bounced' | 'complained'> = {
  'email.bounced': 'bounced',
  'email.complained': 'complained',
};

/**
 * The mail provider's webhook: it reports that an email it had accepted bounced, or was marked as
 * spam. Either is recorded on that email's log entry, which stops further email to that address for a
 * while (see emailBlockedReason).
 *
 * Only a correctly signed, recent message is acted on (see verifyWebhook), and all it can ever do is
 * mark one of our own sent emails by the provider's id. Without the signing secret configured, every
 * call is refused.
 */
export async function POST(request: Request) {
  const secret = serverEnv.RESEND_WEBHOOK_SECRET;
  const admin = createAdminClient();
  if (!secret || !admin) return new Response(null, { status: 503 });

  const body = await request.text();
  if (body.length > 100_000) return new Response(null, { status: 413 });
  const signed = verifyWebhook({
    secret,
    id: request.headers.get('svix-id'),
    timestamp: request.headers.get('svix-timestamp'),
    signature: request.headers.get('svix-signature'),
    body,
  });
  if (!signed) return new Response(null, { status: 401 });

  let json: unknown = null;
  try {
    json = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  const event = eventSchema.safeParse(json);
  // Other events (delivered, opened) and shapes we don't know are acknowledged and ignored.
  const outcome = event.success ? OUTCOMES[event.data.type] : undefined;
  if (!event.success || !outcome) return Response.json({ recorded: false });

  try {
    return Response.json({
      recorded: await markEmailOutcome(admin, event.data.data.email_id, outcome),
    });
  } catch (e) {
    console.error('email webhook failed', { error: String(e) });
    return new Response(null, { status: 500 });
  }
}
