import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, anon, cleanup, createCarzaAdmin, createUser, type TestUser } from './helpers';

// Who agreed to which version of Carza's Terms, and when.

let member: TestUser;
beforeAll(async () => {
  member = await createUser('agrees');
});
afterAll(cleanup);

/** Someone joins, and the form sends the version they agreed to. Answers with what was recorded. */
async function join(agreed_to?: unknown) {
  const { data, error } = await admin.auth.admin.createUser({
    email: `joins-${randomUUID()}@carza.test`,
    email_confirm: true,
    user_metadata: { display_name: 'Joins', agreed_to },
  });
  if (error) throw error;
  const { data: rows } = await admin
    .from('legal_agreements')
    .select('version, agreed_at')
    .eq('user_id', data.user.id);
  await admin.auth.admin.deleteUser(data.user.id);
  return rows;
}

it('joining records the version agreed to, and never fails over it', async () => {
  const [row, ...more] = (await join('2026-12-25')) ?? [];
  expect(row?.version).toBe('2026-12-25');
  expect(Math.abs(Date.now() - Date.parse(row?.agreed_at ?? ''))).toBeLessThan(60_000);
  expect(more).toEqual([]);
  const digits = '٢٠٢٦-١٢-٢٥'; // Also digits, to some rules.
  for (const odd of [undefined, '', 'yes', '2999-01-01', '2020-01-01', digits, { version: 'x' }])
    expect(await join(odd)).toEqual([]);
});

it('a member agrees for themselves, once for each version, and can’t change when', async () => {
  const mine = () => member.client.from('legal_agreements');
  expect((await mine().insert({ version: '2026-12-25' })).error).toBeNull();
  expect((await mine().insert({ version: '2026-12-25' })).error?.code).toBe('23505');
  // As the app does it: agreeing again changes nothing.
  const again = await mine().upsert({ version: '2026-12-25' }, { ignoreDuplicates: true });
  expect(again.error).toBeNull();

  const other = await createUser('agrees2');
  const refused: { version: string; user_id?: string; agreed_at?: string }[] = [
    { version: '2026-12-26', user_id: other.id },
    { version: '2026-12-26', agreed_at: '2026-12-01T00:00:00Z' },
    { version: '2999-01-01' }, // Texts that don't exist yet.
  ];
  for (const row of refused) expect((await mine().insert(row)).error?.code).toBe('42501');
  expect(
    (await mine().update({ version: '2026-12-26' }).eq('user_id', member.id)).error?.code,
  ).toBe('42501');
  expect((await mine().delete().eq('user_id', member.id)).error?.code).toBe('42501');

  // Nobody else reads it.
  expect((await mine().select('version')).data).toEqual([{ version: '2026-12-25' }]);
  for (const who of [other, await createCarzaAdmin('agreesadmin')])
    expect((await who.client.from('legal_agreements').select('version')).data).toEqual([]);
  expect((await anon().from('legal_agreements').select('version')).error?.code).toBe('42501');
});
