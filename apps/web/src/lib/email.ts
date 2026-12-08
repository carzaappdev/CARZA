import 'server-only';
import { createHash } from 'node:crypto';
import { closeEmailLog, openEmailLog, type EmailLogEntry, type TypedClient } from '@carza/db';
import type { EmailContent } from '@carza/shared';
import { clientEnv } from '@/env/client';
import { serverEnv } from '@/env/server';
import { deliver, renderEmail, type OutgoingEmail } from './mail-core';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** The secret-key client: the only one that can write the email log. */
type Admin = TypedClient;

/**
 * Hands one email to the mail adapter: Resend when RESEND_API_KEY and EMAIL_FROM are set, otherwise
 * the mock adapter, which sends nothing and reports 'logged'. Never throws.
 */
export const deliverEmail = (email: OutgoingEmail) =>
  deliver(email, { apiKey: serverEnv.RESEND_API_KEY, from: serverEnv.EMAIL_FROM });

/** Whether the provider accepted the email. Callers treat email as best effort. */
export async function sendEmail(email: OutgoingEmail) {
  return (await deliverEmail(email)).status === 'sent';
}

type LoggedEmail = Omit<EmailLogEntry, 'subject'> & { content: EmailContent };

/**
 * Sends an email and records what became of it in email_log (never the body, never a link). The log
 * helpers decide whether it may go at all: no recent bounce or spam complaint for that address, the
 * hourly and daily limits, not the same thing twice in an hour, one email per notification. Returns
 * the outcome; never throws.
 */
export async function sendLoggedEmail(
  admin: Admin,
  email: LoggedEmail,
): Promise<'sent' | 'logged' | 'failed' | 'skipped'> {
  const to = email.to.trim().toLowerCase();
  // One line, whatever the names in it contain.
  const subject = email.content.subject
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, 200);
  try {
    const id = await openEmailLog(admin, { ...email, to, subject });
    if (!id) return 'skipped';
    const { text, html } = renderEmail(email.content, clientEnv.NEXT_PUBLIC_SITE_URL);
    const delivery = await deliverEmail({
      to,
      subject,
      text,
      html,
      // The log entry's own id: a retry of this entry can never deliver a second copy.
      idempotencyKey: `carza-${id}`,
    });
    await closeEmailLog(admin, id, {
      status: delivery.status,
      provider: delivery.provider,
      providerId: delivery.status === 'sent' ? delivery.providerId : null,
      attempts: delivery.attempts,
      error: delivery.status === 'failed' ? delivery.error : undefined,
    });
    if (delivery.status === 'failed')
      console.error('email not delivered', { kind: email.kind, error: delivery.error });
    return delivery.status;
  } catch (e) {
    console.error('sendLoggedEmail failed', { kind: email.kind, error: String(e) });
    return 'failed';
  }
}

/** The "you're on the list" email for a new waitlist signup. */
export function sendWaitlistConfirmation(email: string, firstName?: string) {
  const greeting = firstName ? `Hi ${firstName},` : 'Hi,';
  const lines = [
    'Thanks for joining the CARZA founding member waitlist. We’ll be in touch with launch updates and early-access announcements.',
    'If you didn’t sign up, you can ignore this email.',
  ];
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:32px 20px;background:#ffffff;color:#111111;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6">
<div style="max-width:480px;margin:0 auto">
<p style="margin:0 0 28px;font-size:22px;font-weight:800;letter-spacing:0.28em">CARZA</p>
<h1 style="margin:0 0 20px;font-size:22px;font-weight:800;letter-spacing:0.06em">YOU’RE ON THE LIST.</h1>
<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
${lines.map((l, i) => `<p style="margin:0 0 16px${i ? ';color:#666666;font-size:14px' : ''}">${escapeHtml(l)}</p>`).join('\n')}
<p style="margin:28px 0 0;color:#666666;font-size:14px">CARZA · Cars. Culture. Community.</p>
</div></body></html>`;
  return sendEmail({
    to: email,
    subject: 'You’re on the CARZA waitlist',
    text: [
      greeting,
      '',
      ...lines.flatMap((l) => [l, '']),
      'CARZA · Cars. Culture. Community.',
    ].join('\n'),
    html,
    // Same address, same key: a retried request can't send it twice.
    idempotencyKey: `waitlist-${createHash('sha256').update(email).digest('hex').slice(0, 32)}`,
  });
}
