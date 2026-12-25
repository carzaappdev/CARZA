import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createUser,
  uploadViaReservation,
  type TestUser,
} from './helpers';

let boss: TestUser;
let colleague: TestUser;
let member: TestUser;
/** Each test's sender is one of its own. */
const sender = () => randomBytes(32).toString('hex');
const made: string[] = [];

const request = (hash = sender()) => ({
  p_location: 'The second photo of @someone’s last post',
  p_details: '',
  p_minor: false,
  p_for_someone_else: false,
  p_name: ' Sam Rivera ',
  p_email: 'Sam@Example.com',
  p_sender_hash: hash,
});
async function ask(hash?: string) {
  const { data, error } = await admin.rpc('request_image_removal', request(hash));
  if (data) made.push(data);
  return { id: data ?? '', code: error?.code };
}

beforeAll(async () => {
  [boss, colleague, member] = await Promise.all([
    createCarzaAdmin('imgboss'),
    createCarzaAdmin('imgcolleague'),
    createUser('imgmember'),
  ]);
});
afterAll(async () => {
  await admin.from('removal_requests').delete().in('id', made);
  await cleanup();
});

describe('a request to take down an intimate image', () => {
  it('comes through the server only, and every Carza admin is told', async () => {
    for (const client of [anon(), member.client, boss.client])
      expect((await client.rpc('request_image_removal', request())).error?.code).toBe('42501');

    expect((await ask()).code).toBeUndefined();
    for (const who of [boss, colleague]) {
      const { data } = await who.client
        .from('notifications')
        .select('data')
        .eq('type', 'removal_requested');
      expect(data).toEqual([{ data: {} }]);
    }
    const { data: theirs } = await member.client
      .from('notifications')
      .select('id')
      .eq('type', 'removal_requested');
    expect(theirs).toEqual([]);
  });

  it('is read by Carza’s admins and nobody else, without the sender’s code', async () => {
    const { id } = await ask();
    const { data } = await boss.client
      .from('removal_requests')
      .select('name, email, details, closed_at')
      .eq('id', id)
      .single();
    expect(data).toEqual({
      name: 'Sam Rivera',
      email: 'sam@example.com',
      details: null,
      closed_at: null,
    });
    expect((await member.client.from('removal_requests').select('id')).data).toEqual([]);
    expect((await anon().from('removal_requests').select('id')).error?.code).toBe('42501');
    expect((await boss.client.from('removal_requests').select('sender_hash')).error?.code).toBe(
      '42501',
    );
  });

  it('is closed once, by an admin, and never written another way', async () => {
    const { id } = await ask();
    const close = (as: TestUser) =>
      as.client.rpc('close_removal_request', { p_id: id, p_taken_down: true, p_note: ' Done ' });
    expect((await close(member)).error?.code).toBe('42501');
    expect((await close(boss)).error).toBeNull();
    expect((await close(colleague)).error?.code).toBe('P0002');
    const { data } = await admin.from('removal_requests').select().eq('id', id).single();
    expect(data).toMatchObject({
      closed_by: boss.id,
      taken_down: true,
      note: 'Done',
      sender_hash: null,
    });

    const table = boss.client.from('removal_requests');
    expect((await table.update({ note: 'Changed' }).eq('id', id)).error?.code).toBe('42501');
    expect((await table.delete().eq('id', id)).error?.code).toBe('42501');
  });

  it('is one of ten a day from one sender', async () => {
    const hash = sender();
    const sent = await Promise.all(Array.from({ length: 12 }, () => ask(hash)));
    expect(sent.filter(({ code }) => !code)).toHaveLength(10);
    expect(sent.filter(({ code }) => code === 'CZ429')).toHaveLength(2);
    expect((await ask()).code).toBeUndefined();
  });
});

it('identical copies of a public file are found wherever they are, by the server only', async () => {
  const picture = new Blob([randomBytes(600)], { type: 'image/webp' });
  const other = new Blob([randomBytes(600)], { type: 'image/webp' });
  const [first, copy] = await Promise.all([
    uploadViaReservation(member, 'avatars', member.id, picture),
    uploadViaReservation(boss, 'avatars', boss.id, picture),
    uploadViaReservation(member, 'avatars', member.id, other),
  ]);
  const at = (path: string | null) => ({ p_bucket: 'avatars', p_path: path ?? '' });
  const { data } = await admin.rpc('identical_public_files', at(first.path));
  expect(data?.map(({ path }) => path).sort()).toEqual([first.path, copy.path].sort());
  expect((await admin.rpc('identical_public_files', at('nothing/here.webp'))).data).toEqual([]);
  expect((await boss.client.rpc('identical_public_files', at(first.path))).error?.code).toBe(
    '42501',
  );

  // Out of public reach, a file is nobody's copy anymore.
  const held = `test/${first.path ?? ''}`;
  const { error } = await admin.storage
    .from('avatars')
    .move(first.path ?? '', held, { destinationBucket: 'removed-content' });
  expect(error).toBeNull();
  const { data: left } = await admin.rpc('identical_public_files', at(copy.path));
  expect(left?.map(({ path }) => path)).toEqual([copy.path]);
  await admin.storage.from('removed-content').remove([held]);
});
