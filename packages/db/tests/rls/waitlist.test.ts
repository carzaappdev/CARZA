import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anon, cleanup, createUser, type TestUser } from './helpers';

let user: TestUser;
let boss: TestUser;
const sender = () => randomUUID().replaceAll('-', '').repeat(2);
const email = () => `wl-${randomUUID().slice(0, 8)}@rls.test`;
const join = (e: string, hash = sender(), name = '') =>
  admin.rpc('join_waitlist', {
    p_email: e,
    p_first_name: name,
    p_source: 'coming-soon',
    p_sender_hash: hash,
  });

beforeAll(async () => {
  user = await createUser('wl-user');
  boss = await createUser('wl-admin');
  await admin.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
});
afterAll(async () => {
  await admin.from('waitlist_signups').delete().like('email', 'wl-%@rls.test');
  await cleanup();
});

describe('waitlist', () => {
  it('normalizes emails and never duplicates them', async () => {
    const e = email();
    expect((await join(`  ${e.toUpperCase()} `, sender(), ' Sam ')).data).toBe('joined');
    expect((await join(e, sender(), 'Other')).data).toBe('exists');
    const { data } = await admin
      .from('waitlist_signups')
      .select('email, first_name')
      .eq('email', e);
    expect(data).toEqual([{ email: e, first_name: 'Sam' }]);
  });

  it('rejects an invalid email', async () => {
    expect((await join('not-an-email')).error?.code).toBe('23514');
  });

  it('limits new signups per sender to 10 an hour', async () => {
    const hash = sender();
    for (let i = 0; i < 10; i++) expect((await join(email(), hash)).data).toBe('joined');
    expect((await join(email(), hash)).error?.code).toBe('CZ429');
  });

  it('can only be joined with the secret key', async () => {
    const args = {
      p_email: email(),
      p_first_name: '',
      p_source: 'coming-soon',
      p_sender_hash: sender(),
    };
    expect((await anon().rpc('join_waitlist', args)).error).not.toBeNull();
    expect((await user.client.rpc('join_waitlist', args)).error).not.toBeNull();
  });

  it('is readable by admins only and writable by nobody through the API', async () => {
    await join(email());
    expect((await anon().from('waitlist_signups').select('id')).error).not.toBeNull();
    expect((await user.client.from('waitlist_signups').select('id')).data).toEqual([]);
    expect((await boss.client.from('waitlist_signups').select('id')).data?.length).toBeGreaterThan(
      0,
    );
    const insert = await user.client
      .from('waitlist_signups')
      .insert({ email: email(), sender_hash: sender() });
    expect(insert.error).not.toBeNull();
  });
});
