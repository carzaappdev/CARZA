import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EmailContent } from '@carza/shared';

// The parts of sending email that don't depend on this app's environment, so they can be tested:
// handing a message to the provider, laying a message out, and checking a provider webhook is real.
// Server code only (lib/email.ts is the door to it); it takes its key as an argument and reads none.

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The provider delivers at most one email per key, so a retry can't send it twice. */
  idempotencyKey?: string;
};

export type Delivery =
  | { status: 'sent'; provider: 'resend'; providerId: string | null; attempts: number }
  /** No provider is configured: nothing was sent. */
  | { status: 'logged'; provider: 'mock'; attempts: 0 }
  | { status: 'failed'; provider: 'resend'; error: string; attempts: number };

export type MailConfig = {
  apiKey?: string;
  from?: string;
  fetch?: typeof fetch;
  /** Pause before the one retry. */
  retryDelayMs?: number;
};

const RESEND_URL = 'https://api.resend.com/emails';

/**
 * Hands one email to Resend. Never throws. A network failure, a rate limit (429) or a provider error
 * (5xx) is tried once more with the same idempotency key; anything else the provider refuses is final.
 * With no API key or sender configured it sends nothing and says so ('logged'): the mock adapter.
 */
export async function deliver(email: OutgoingEmail, config: MailConfig): Promise<Delivery> {
  const { apiKey, from } = config;
  if (!apiKey || !from) return { status: 'logged', provider: 'mock', attempts: 0 };
  const send = config.fetch ?? fetch;
  let error = 'unknown';
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, config.retryDelayMs ?? 600));
    try {
      const res = await send(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(email.idempotencyKey ? { 'Idempotency-Key': email.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
        return {
          status: 'sent',
          provider: 'resend',
          providerId: typeof body?.id === 'string' ? body.id : null,
          attempts: attempt,
        };
      }
      error = `provider answered ${res.status}`;
      if (res.status !== 429 && res.status < 500)
        return { status: 'failed', provider: 'resend', error, attempts: attempt };
    } catch (e) {
      error = e instanceof Error ? e.name : 'request failed';
    }
  }
  return { status: 'failed', provider: 'resend', error, attempts: 2 };
}

export const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** The button's address: a path on this site, or a full https link we built ourselves. */
function actionUrl(href: string, siteUrl: string) {
  const url = new URL(href, siteUrl);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : siteUrl;
}

/**
 * The top of every email: the official CARZA logo. The file has the logo on its own white background,
 * so a mail app that darkens the page cannot leave a black logo on a dark one. Mail apps that hold
 * images back show the alt text, set like a header.
 */
export const emailLogo = (siteUrl: string) =>
  `<p style="margin:0 0 28px"><img src="${escapeHtml(new URL('/brand/carza-logo-email.png', siteUrl).toString())}" alt="CARZA" width="139" height="25" style="display:block;border:0;width:139px;height:25px;color:#111111;font-size:22px;line-height:25px;font-weight:800;letter-spacing:0.28em"></p>`;

/** How an activity email ends. An email with its own reason for arriving (`content.footer`) ends with that. */
const ACTIVITY_FOOTER =
  'You’re getting this because of your activity on CARZA. You can turn activity emails off in Settings.';

/**
 * Lays an email out as plain text and as HTML in Carza's look. Everything is escaped: names and
 * message previews come from people.
 */
export function renderEmail(
  content: EmailContent,
  siteUrl: string,
): { text: string; html: string } {
  const link = content.action ? actionUrl(content.action.href, siteUrl) : null;
  const footer = content.footer ?? ACTIVITY_FOOTER;
  const text = [
    content.heading,
    '',
    ...content.lines.flatMap((l) => [l, '']),
    ...(content.action && link ? [`${content.action.label}: ${link}`, ''] : []),
    footer,
    'CARZA · Cars. Culture. Community.',
  ].join('\n');
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:32px 20px;background:#ffffff;color:#111111;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6">
<div style="max-width:480px;margin:0 auto">
${emailLogo(siteUrl)}
<h1 style="margin:0 0 20px;font-size:22px;line-height:1.25;font-weight:800">${escapeHtml(content.heading)}</h1>
${content.lines.map((l) => `<p style="margin:0 0 16px">${escapeHtml(l)}</p>`).join('\n')}
${
  content.action && link
    ? `<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:999px">${escapeHtml(content.action.label)}</a></p>`
    : ''
}
<p style="margin:28px 0 0;color:#666666;font-size:13px">${escapeHtml(footer)}</p>
<p style="margin:8px 0 0;color:#666666;font-size:13px">CARZA · Cars. Culture. Community.</p>
</div></body></html>`;
  return { text, html };
}

/**
 * Whether a webhook really came from the mail provider. Resend signs its webhooks the Svix way: an
 * HMAC-SHA256 of "<id>.<timestamp>.<body>" with the endpoint's secret, sent as "v1,<base64>" (several
 * may be listed). Old or future-dated messages are refused so a captured one can't be replayed.
 */
export function verifyWebhook(input: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: number;
}): boolean {
  const { secret, id, timestamp, signature, body } = input;
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  const age = Math.abs((input.now ?? Date.now()) / 1000 - Number(timestamp));
  if (age > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  if (!key.length) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value) return false;
    const given = Buffer.from(value, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
