import 'server-only';
import { createHash } from 'node:crypto';
import { serverEnv } from '@/env/server';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

type Email = { to: string; subject: string; text: string; html: string; idempotencyKey?: string };

/**
 * Sends one email through Resend's HTTP API. Returns whether Resend accepted it. Never throws: callers
 * treat email as best effort. Off (returns false) until RESEND_API_KEY and EMAIL_FROM are set.
 */
export async function sendEmail({ to, subject, text, html, idempotencyKey }: Email) {
  const key = serverEnv.RESEND_API_KEY;
  const from = serverEnv.EMAIL_FROM;
  if (!key || !from) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error('sendEmail: Resend refused', { status: res.status, subject });
    return res.ok;
  } catch (e) {
    console.error('sendEmail: request failed', { subject, error: String(e) });
    return false;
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
