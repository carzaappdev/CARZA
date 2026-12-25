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

const request = (hash = sender(), minor = false) => ({
  p_location: 'The second photo of @someone’s last post',
  p_details: '',
  p_minor: minor,
  p_for_someone_else: false,
  p_name: ' Sam Rivera ',
  p_email: 'Sam@Example.com',
  p_sender_hash: hash,
});
async function ask(hash?: string, minor?: boolean) {
  const { data, error } = await admin.rpc('request_image_removal', request(hash, minor));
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
      as.client.rpc('close_removal_request', {
        p_id: id,
        p_taken_down: true,
        p_note: ' Done ',
        p_minor: false,
      });
    expect((await close(member)).error?.code).toBe('42501');
    expect((await close(boss)).error).toBeNull();
    expect((await close(colleague)).error?.code).toBe('P0002');
    const { data } = await admin.from('removal_requests').select().eq('id', id).single();
    expect(data).toMatchObject({
      closed_by: boss.id,
      taken_down: true,
      note: 'Done',
      minor: false,
    });

    const table = boss.client.from('removal_requests');
    expect((await table.update({ note: 'Changed' }).eq('id', id)).error?.code).toBe('42501');
    expect((await table.delete().eq('id', id)).error?.code).toBe('42501');
  });

  it('is one of ten a day from one sender, closed or not', async () => {
    const hash = sender();
    const sent = await Promise.all(Array.from({ length: 12 }, () => ask(hash)));
    expect(sent.filter(({ code }) => !code)).toHaveLength(10);
    expect(sent.filter(({ code }) => code === 'CZ429')).toHaveLength(2);
    const { error } = await boss.client.rpc('close_removal_request', {
      p_id: sent.find(({ code }) => !code)?.id ?? '',
      p_taken_down: false,
      p_note: 'Nothing there',
      p_minor: false,
    });
    expect(error).toBeNull();
    expect((await ask(hash)).code).toBe('CZ429');
    expect((await ask()).code).toBeUndefined();
  });
});

describe('the image', () => {
  const picture = () => new Blob([randomBytes(600)], { type: 'image/webp' });
  const upload = async (as: TestUser, bucket: 'avatars' | 'post-photos' | 'reels', file: Blob) =>
    (await uploadViaReservation(as, bucket, as.id, file)).path ?? '';
  const places = async (path: string) =>
    (await admin.rpc('places_of_files', { p_files: [`avatars/${path}`] })).data;
  const hold = async (path: string, id: string) => {
    const held = `${id}/avatars/${path}`;
    const { error } = await admin.storage
      .from('avatars')
      .move(path, held, { destinationBucket: 'removed-content' });
    expect(error).toBeNull();
    return held;
  };

  it('is found with its identical copies and the pages they are on, by the server only', async () => {
    const image = picture();
    const [asked, banner, photo, cover, other] = await Promise.all([
      upload(member, 'avatars', image),
      upload(colleague, 'avatars', image),
      upload(boss, 'post-photos', image),
      upload(member, 'reels', image),
      upload(member, 'avatars', picture()),
    ]);
    const [profile, post, reel] = await Promise.all([
      colleague.client
        .from('profiles')
        .update({ cover_path: banner })
        .eq('id', colleague.id)
        .select('username')
        .single(),
      boss.client
        .from('posts')
        .insert({ body: '', photos: [{ path: photo, width: 1, height: 1 }] })
        .select('id')
        .single(),
      member.client
        .from('reels')
        .insert({
          video_path: cover.replace('.webp', '.mp4'),
          poster_path: cover,
          width: 1,
          height: 1,
          duration_seconds: 1,
        })
        .select('id')
        .single(),
    ]);

    const itself = `/storage/v1/object/public/avatars/${asked}`;
    const copies = [
      `/u/${profile.data?.username ?? ''}`,
      `/p/${post.data?.id ?? ''}`,
      `/reels/${reel.data?.id ?? ''}`,
    ];
    const [first, ...rest] = (await places(asked)) ?? [];
    expect(first).toBe(itself);
    expect(rest.toSorted()).toEqual(copies.toSorted());
    expect(await places(other)).toEqual([`/storage/v1/object/public/avatars/${other}`]);
    expect(await places('nothing/here.webp')).toEqual([]);

    // Out of public reach, a file is nobody's copy anymore.
    const { id } = await ask();
    const held = await hold(asked, id);
    expect((await places(banner))?.toSorted()).toEqual(copies.toSorted());
    for (const client of [anon(), member.client, boss.client]) {
      const answers = await Promise.all([
        client.rpc('places_of_files', { p_files: [`avatars/${banner}`] }),
        client.rpc('held_for_removal', { p_id: id }),
      ]);
      expect(answers.map(({ error }) => error?.code)).toEqual(['42501', '42501']);
    }
    await admin.storage.from('removed-content').remove([held]);
  });

  it('is deleted with the request, unless the person shown was under 18', async () => {
    const [adult, minor] = await Promise.all([ask(), ask(undefined, true)]);
    const held = async ({ id }: { id: string }) =>
      (await admin.rpc('held_for_removal', { p_id: id })).data;
    const files = await Promise.all(
      [adult, minor].map(async ({ id }) => hold(await upload(member, 'avatars', picture()), id)),
    );
    expect(await held(adult)).toEqual([files[0]]);
    expect(await held(minor)).toEqual([]);

    // The admin says so too, where whoever asked didn't.
    await boss.client.rpc('close_removal_request', {
      p_id: adult.id,
      p_taken_down: true,
      p_note: '',
      p_minor: true,
    });
    expect(await held(adult)).toEqual([]);
    await admin.storage.from('removed-content').remove(files);
  });
});
