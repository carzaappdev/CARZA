import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { deliver, renderEmail, verifyWebhook, type OutgoingEmail } from './mail-core';

const email: OutgoingEmail = {
  to: 'dana@lakeside.example',
  subject: 'Hello',
  text: 'Hello',
  html: '<p>Hello</p>',
  idempotencyKey: 'carza-123',
};
const configured = {
  apiKey: 're_test_key',
  from: 'CARZA <hello@mail.carza.example>',
  retryDelayMs: 0,
};
const answer = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('deliver', () => {
  it('sends nothing without a provider key and sender, and says so', async () => {
    const fetch = vi.fn();
    expect(await deliver(email, { fetch })).toEqual({
      status: 'logged',
      provider: 'mock',
      attempts: 0,
    });
    expect(await deliver(email, { apiKey: 're_test_key', fetch })).toMatchObject({
      status: 'logged',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('hands the message to the provider with the key in a header and an idempotency key', async () => {
    const fetch = vi.fn(async () => answer(200, { id: 'email_abc' }));
    expect(await deliver(email, { ...configured, fetch })).toEqual({
      status: 'sent',
      provider: 'resend',
      providerId: 'email_abc',
      attempts: 1,
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer re_test_key',
      'Idempotency-Key': 'carza-123',
    });
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      from: configured.from,
      to: ['dana@lakeside.example'],
      subject: 'Hello',
      text: 'Hello',
      html: '<p>Hello</p>',
    });
    // The key travels in the header only.
    expect(String(init.body)).not.toContain('re_test_key');
  });

  it('tries once more after a provider error, a rate limit or a network failure, with the same key', async () => {
    for (const first of [
      () => answer(503),
      () => answer(429),
      () => Promise.reject(new Error('down')),
    ]) {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockImplementationOnce(async () => first())
        .mockImplementationOnce(async () => answer(200, { id: 'email_retry' }));
      expect(await deliver(email, { ...configured, fetch })).toMatchObject({
        status: 'sent',
        attempts: 2,
      });
      const keys = fetch.mock.calls.map(
        (call) => (call[1]?.headers as Record<string, string>)['Idempotency-Key'],
      );
      expect(keys).toEqual(['carza-123', 'carza-123']);
    }
  });

  it('gives up after the second failure, and does not retry what the provider refuses outright', async () => {
    const down = vi.fn(async () => answer(500));
    expect(await deliver(email, { ...configured, fetch: down })).toEqual({
      status: 'failed',
      provider: 'resend',
      error: 'provider answered 500',
      attempts: 2,
    });
    expect(down).toHaveBeenCalledTimes(2);

    const refused = vi.fn(async () => answer(422, { message: 'domain is not verified' }));
    expect(await deliver(email, { ...configured, fetch: refused })).toMatchObject({
      status: 'failed',
      error: 'provider answered 422',
      attempts: 1,
    });
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('never throws, and never puts the provider’s reply or the key in the error', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed: re_test_key');
    });
    const result = await deliver(email, { ...configured, fetch });
    expect(result).toMatchObject({ status: 'failed', error: 'TypeError' });
  });
});

describe('renderEmail', () => {
  const content = {
    subject: 'A dealer replied to you on CARZA',
    heading: 'A dealer replied to you on CARZA',
    lines: ['Lakeside <b>Toyota</b>: “Is 3 & 4 ok?”'],
    action: { label: 'Open the conversation', href: '/messages/abc' },
  };

  it('escapes what people wrote', () => {
    const { html } = renderEmail(content, 'https://carza.example');
    expect(html).toContain('Lakeside &lt;b&gt;Toyota&lt;/b&gt;: “Is 3 &amp; 4 ok?”');
    expect(html).not.toContain('<b>Toyota</b>');
  });

  it('points the button at this site, in both versions', () => {
    const { text, html } = renderEmail(content, 'https://carza.example');
    expect(html).toContain('href="https://carza.example/messages/abc"');
    expect(text).toContain('Open the conversation: https://carza.example/messages/abc');
    expect(text.split('\n')[0]).toBe(content.heading);
  });

  it('keeps a full invitation link as it is, and refuses a link that is not a web address', () => {
    const link = `https://carza.example/dealer/invite/${'ab'.repeat(32)}`;
    const invite = { ...content, action: { label: 'Accept invitation', href: link } };
    expect(renderEmail(invite, 'https://carza.example').html).toContain(`href="${link}"`);
    const bad = { ...content, action: { label: 'Open', href: 'javascript:alert(1)' } };
    const { html } = renderEmail(bad, 'https://carza.example');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="https://carza.example"');
  });

  it('opens with the official logo, not the name set in type', () => {
    const { html, text } = renderEmail(content, 'https://carza.example');
    expect(html).toContain(
      '<img src="https://carza.example/brand/carza-logo-email.png" alt="CARZA" width="139" height="25"',
    );
    // The name is in the page once as a header: the logo's alt text, for mail apps that hold images back.
    expect(html).not.toMatch(/>CARZA</);
    expect(text).not.toContain('carza-logo');
  });

  it('says how to stop activity emails', () => {
    expect(renderEmail(content, 'https://carza.example').text).toMatch(/turn activity emails off/);
  });

  it('ends with the email’s own reason where it has one, in both versions, escaped', () => {
    const invited = {
      ...content,
      footer: 'You’re getting this because someone at A & B <Motors> invited you.',
    };
    const { text, html } = renderEmail(invited, 'https://carza.example');
    expect(text).toContain('someone at A & B <Motors> invited you.');
    expect(html).toContain('someone at A &amp; B &lt;Motors&gt; invited you.');
    // Not the activity ending as well: this address may have no account to change settings in.
    expect(text).not.toMatch(/turn activity emails off/);
    expect(html).not.toMatch(/turn activity emails off/);
  });
});

describe('verifyWebhook', () => {
  const secretBytes = Buffer.from('a-test-signing-secret-of-32-byte');
  const secret = `whsec_${secretBytes.toString('base64')}`;
  const body = JSON.stringify({ type: 'email.bounced', data: { email_id: 'email_abc' } });
  const now = 1_797_000_000_000;
  const timestamp = String(now / 1000);
  const sign = (id: string, ts: string, payload: string, key = secretBytes) =>
    `v1,${createHmac('sha256', key).update(`${id}.${ts}.${payload}`).digest('base64')}`;
  const base = { secret, id: 'msg_1', timestamp, body, now };

  it('accepts a message signed with the endpoint’s secret', () => {
    expect(verifyWebhook({ ...base, signature: sign('msg_1', timestamp, body) })).toBe(true);
    // Several signatures may be listed while a secret is being rotated.
    expect(verifyWebhook({ ...base, signature: `v1,AAAA ${sign('msg_1', timestamp, body)}` })).toBe(
      true,
    );
  });

  it('refuses a changed body, another id, the wrong secret, or no signature', () => {
    const signature = sign('msg_1', timestamp, body);
    expect(verifyWebhook({ ...base, signature, body: body.replace('bounced', 'delivered') })).toBe(
      false,
    );
    expect(verifyWebhook({ ...base, signature, id: 'msg_2' })).toBe(false);
    expect(
      verifyWebhook({ ...base, signature: sign('msg_1', timestamp, body, Buffer.from('other')) }),
    ).toBe(false);
    expect(verifyWebhook({ ...base, signature: null })).toBe(false);
    expect(verifyWebhook({ ...base, signature: 'v2,whatever' })).toBe(false);
  });

  it('refuses a message replayed more than five minutes later', () => {
    const signature = sign('msg_1', timestamp, body);
    expect(verifyWebhook({ ...base, signature, now: now + 4 * 60_000 })).toBe(true);
    expect(verifyWebhook({ ...base, signature, now: now + 6 * 60_000 })).toBe(false);
    expect(verifyWebhook({ ...base, signature, timestamp: 'yesterday' })).toBe(false);
  });
});
