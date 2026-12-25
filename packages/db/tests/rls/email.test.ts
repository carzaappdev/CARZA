import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EMAIL_LIMITS,
  claimNotificationEmail,
  closeEmailLog,
  emailBlockedReason,
  markEmailOutcome,
  openEmailLog,
} from '../../src/queries/email-log';
import { admin, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// Email: a notification is emailed once; an address is never sent too much, or again after it
// bounced; and the record of it all can be written only by the server and read only by Carza.

let member: TestUser;
let other: TestUser;
let carza: TestUser;
const addresses: string[] = [];

/** A fresh address, so each test has the limits to itself. */
const address = () => {
  const to = `mail-${randomUUID().slice(0, 12)}@rls.test`;
  addresses.push(to);
  return to;
};

const EMAILED = [
  'offer_received',
  'offer_countered',
  'new_message',
  'dealership_verified',
] as const;

const notify = async (
  type: 'offer_countered' | 'post_like' | 'dealership_verified',
  overrides: { read_at?: string; created_at?: string } = {},
) => {
  const { data, error } = await admin
    .from('notifications')
    .insert({ user_id: member.id, type, data: { amount_cents: 21_500_000 }, ...overrides })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
};

const entries = async (to: string) =>
  (
    await admin
      .from('email_log')
      .select('status, last_error, provider, attempts')
      .eq('to_address', to)
      .order('created_at')
  ).data ?? [];

beforeAll(async () => {
  [member, other, carza] = await Promise.all([
    createUser('mailmember'),
    createUser('mailother'),
    createCarzaAdmin('mailcarza'),
  ]);
});
afterAll(async () => {
  if (addresses.length) await admin.from('email_log').delete().in('to_address', addresses);
  await cleanup();
});

describe('who can touch the email record', () => {
  it('only the server writes the log; Carza reads it; members see nothing of it', async () => {
    const to = address();
    const id = await openEmailLog(admin, { kind: 'dealer_invitation', to, subject: 'Join us' });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    for (const user of [member, other]) {
      expect((await user.client.from('email_log').select('id').eq('to_address', to)).data).toEqual(
        [],
      );
      const insert = await user.client
        .from('email_log')
        .insert({ kind: 'dealer_invitation', to_address: 'x@rls.test', subject: 'Hi' });
      expect(insert.error).not.toBeNull();
    }
    expect(
      (await carza.client.from('email_log').select('id').eq('to_address', to)).data,
    ).toHaveLength(1);
    // Carza reads; it doesn't rewrite history either.
    await carza.client.from('email_log').update({ status: 'sent' }).eq('to_address', to);
    await carza.client.from('email_log').delete().eq('to_address', to);
    expect(await entries(to)).toMatchObject([{ status: 'queued' }]);
  });

  it('holds who, what kind and the outcome: never the message or a link', async () => {
    const to = address();
    await openEmailLog(admin, { kind: 'dealer_invitation', to, subject: 'Join us' });
    const { data } = await admin.from('email_log').select('*').eq('to_address', to).single();
    expect(Object.keys(data ?? {}).sort()).toEqual(
      [
        'attempts',
        'created_at',
        'dealership_id',
        'dedupe_key',
        'id',
        'kind',
        'last_error',
        'notification_id',
        'provider',
        'provider_id',
        'sent_at',
        'status',
        'subject',
        'to_address',
        'user_id',
      ].sort(),
    );
  });

  it('nobody can mark their own notification as emailed, or anything but read', async () => {
    const id = await notify('offer_countered');
    const forged = await member.client
      .from('notifications')
      .update({ emailed_at: new Date().toISOString() } as never)
      .eq('id', id);
    expect(forged.error?.code).toBe('42501');
    const { data } = await admin.from('notifications').select('emailed_at').eq('id', id).single();
    expect(data?.emailed_at).toBeNull();
  });

  it('the activity-email switch is each person’s own', async () => {
    const mine = await member.client
      .from('profile_private')
      .update({ email_off: true })
      .eq('user_id', member.id)
      .select('email_off');
    expect(mine.data).toEqual([{ email_off: true }]);
    const theirs = await other.client
      .from('profile_private')
      .update({ email_off: false })
      .eq('user_id', member.id)
      .select('email_off');
    expect(theirs.data ?? []).toEqual([]);
    const { data } = await admin
      .from('profile_private')
      .select('email_off')
      .eq('user_id', member.id)
      .single();
    expect(data?.email_off).toBe(true);
  });
});

describe('claiming a notification for email', () => {
  it('happens once', async () => {
    const id = await notify('offer_countered');
    const first = await claimNotificationEmail(admin, id, EMAILED);
    expect(first).toMatchObject({ userId: member.id, type: 'offer_countered' });
    expect(await claimNotificationEmail(admin, id, EMAILED)).toBeNull();
  });

  it('five calls at the same moment claim it once', async () => {
    const id = await notify('offer_countered');
    const claims = await Promise.all(
      Array.from({ length: 5 }, () => claimNotificationEmail(admin, id, EMAILED)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('is only for the kinds that get an email', async () => {
    const id = await notify('post_like');
    expect(await claimNotificationEmail(admin, id, EMAILED)).toBeNull();
    const { data } = await admin.from('notifications').select('emailed_at').eq('id', id).single();
    expect(data?.emailed_at).toBeNull();
  });

  it('is not for something already read, or more than a day old', async () => {
    const read = await notify('offer_countered', { read_at: new Date().toISOString() });
    expect(await claimNotificationEmail(admin, read, EMAILED)).toBeNull();
    const stale = await notify('offer_countered', {
      created_at: new Date(Date.now() - 25 * 3600_000).toISOString(),
    });
    expect(await claimNotificationEmail(admin, stale, EMAILED)).toBeNull();
    expect(await claimNotificationEmail(admin, randomUUID(), EMAILED)).toBeNull();
  });

  it('a signed-in user cannot claim anything, even their own', async () => {
    const id = await notify('offer_countered');
    await expect(claimNotificationEmail(member.client, id, EMAILED)).rejects.toMatchObject({
      code: '42501',
    });
  });
});

describe('the delivery log', () => {
  it('records what became of an email', async () => {
    const to = address();
    const id = await openEmailLog(admin, {
      kind: 'offer_countered',
      to,
      subject: 'A counteroffer',
    });
    expect(await entries(to)).toMatchObject([{ status: 'queued', attempts: 0 }]);

    // No provider configured: recorded as logged, by the mock adapter. Not "sent".
    await closeEmailLog(admin, id ?? '', { status: 'logged', provider: 'mock', attempts: 0 });
    expect(await entries(to)).toEqual([
      { status: 'logged', provider: 'mock', attempts: 0, last_error: null },
    ]);

    const failed = await openEmailLog(admin, { kind: 'offer_countered', to, subject: 'Again' });
    await closeEmailLog(admin, failed ?? '', {
      status: 'failed',
      provider: 'resend',
      attempts: 2,
      error: 'provider answered 500',
    });
    expect((await entries(to)).at(-1)).toEqual({
      status: 'failed',
      provider: 'resend',
      attempts: 2,
      last_error: 'provider answered 500',
    });
  });

  it('has one email per notification', async () => {
    const to = address();
    const notificationId = await notify('dealership_verified');
    const entry = { kind: 'dealership_verified', to, subject: 'Approved', notificationId };
    expect(await openEmailLog(admin, entry)).not.toBeNull();
    expect(await openEmailLog(admin, entry)).toBeNull();
    expect(await entries(to)).toHaveLength(1);
  });

  it('stops at the hourly limit for one address, and says why', async () => {
    const to = address();
    const elsewhere = address();
    for (let i = 0; i < EMAIL_LIMITS.perHour; i++)
      expect(
        await openEmailLog(admin, { kind: 'offer_received', to, subject: `Offer ${i}` }),
      ).not.toBeNull();

    expect(await emailBlockedReason(admin, { to, kind: 'offer_received' })).toBe('rate limited');
    expect(
      await openEmailLog(admin, { kind: 'offer_received', to, subject: 'One more' }),
    ).toBeNull();
    expect((await entries(to)).at(-1)).toMatchObject({
      status: 'skipped',
      last_error: 'rate limited',
    });
    // Skipped emails don't count against the limit, and other addresses are unaffected.
    expect(await emailBlockedReason(admin, { to: elsewhere, kind: 'offer_received' })).toBeNull();
    // An hour on, the address can be written to again.
    const later = new Date(Date.now() + 61 * 60_000);
    expect(await emailBlockedReason(admin, { to, kind: 'offer_received' }, later)).toBeNull();
  });

  it('keeps room for account email however much activity there is', async () => {
    // Anyone can cause activity email to a dealer (messages, offers, test drives). Filling that
    // allowance must not stop "your dealership has been suspended", or a team invitation.
    const to = address();
    for (let i = 0; i < EMAIL_LIMITS.perHour; i++)
      await openEmailLog(admin, { kind: 'offer_received', to, subject: `Offer ${i}` });
    expect(await emailBlockedReason(admin, { to, kind: 'new_message' })).toBe('rate limited');
    for (const kind of ['dealership_suspended', 'dealership_verified', 'dealer_invitation']) {
      expect(await emailBlockedReason(admin, { to, kind })).toBeNull();
      expect(await openEmailLog(admin, { kind, to, subject: 'About your account' })).not.toBeNull();
    }
    // And account email has a limit of its own.
    for (let i = 3; i < EMAIL_LIMITS.perHour; i++)
      await openEmailLog(admin, { kind: 'dealer_invitation', to, subject: `Invitation ${i}` });
    expect(await emailBlockedReason(admin, { to, kind: 'dealer_invitation' })).toBe('rate limited');
  });

  it('sends one email an hour about the same conversation', async () => {
    const to = address();
    const dedupeKey = `new_message:${randomUUID()}`;
    const message = { kind: 'new_message', to, subject: 'A dealer replied', dedupeKey };
    expect(await openEmailLog(admin, message)).not.toBeNull();
    expect(await openEmailLog(admin, message)).toBeNull();
    expect((await entries(to)).at(-1)).toMatchObject({
      status: 'skipped',
      last_error: 'already sent recently',
    });
    // Another conversation is another matter, and so is the same one an hour later.
    expect(
      await openEmailLog(admin, { ...message, dedupeKey: `new_message:${randomUUID()}` }),
    ).not.toBeNull();
    const later = new Date(Date.now() + (EMAIL_LIMITS.dedupeMinutes + 1) * 60_000);
    expect(
      await emailBlockedReason(admin, { to, kind: 'new_message', dedupeKey }, later),
    ).toBeNull();
  });

  it('sends one email an hour about reports, applications and image removal each, however many arrive together', async () => {
    const to = address();
    for (const kind of ['report_received', 'application_received', 'removal_requested']) {
      const alert = { kind, to, subject: 'News for an admin', dedupeKey: kind };
      const sent = await Promise.all(Array.from({ length: 8 }, () => openEmailLog(admin, alert)));
      expect(sent.filter(Boolean)).toHaveLength(1);
      // Another admin has their own.
      expect(await openEmailLog(admin, { ...alert, to: address() })).not.toBeNull();
    }
  });

  it('leaves an address alone after it bounces or complains', async () => {
    for (const outcome of ['bounced', 'complained'] as const) {
      const to = address();
      const providerId = `email_${randomUUID()}`;
      const id = await openEmailLog(admin, { kind: 'offer_received', to, subject: 'Offer' });
      await closeEmailLog(admin, id ?? '', {
        status: 'sent',
        provider: 'resend',
        providerId,
        attempts: 1,
      });
      expect(await emailBlockedReason(admin, { to, kind: 'offer_received' })).toBeNull();

      expect(await markEmailOutcome(admin, providerId, outcome)).toBe(true);
      expect(await emailBlockedReason(admin, { to, kind: 'offer_received' })).toBe(
        'address bounced or complained',
      );
      // A bounced address gets nothing at all, account email included.
      expect(await emailBlockedReason(admin, { to, kind: 'dealership_suspended' })).toBe(
        'address bounced or complained',
      );
      expect(await openEmailLog(admin, { kind: 'offer_received', to, subject: 'Next' })).toBeNull();
      expect((await entries(to)).map((e) => e.status)).toEqual([outcome, 'skipped']);
    }
    expect(await markEmailOutcome(admin, `email_${randomUUID()}`, 'bounced')).toBe(false);
  });
});
