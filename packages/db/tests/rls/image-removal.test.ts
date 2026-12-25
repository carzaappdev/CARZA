import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createServiceShop,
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
  const inPublic = (file: string) => `/storage/v1/object/public/${file}`;
  /** Where files ("<bucket>/<path>") are: their own places, then those of their copies. */
  const places = async (...files: string[]) => {
    const { data } = await admin.rpc('places_of_files', { p_files: files });
    const of = (copies: boolean) =>
      data?.filter(({ copy }) => copy === copies).map(({ place }) => place);
    return { own: of(false), copies: of(true)?.toSorted() };
  };
  const hold = async (file: string, id: string) => {
    const [bucket = ''] = file.split('/');
    const held = `${id}/${file}`;
    const { error } = await admin.storage
      .from(bucket)
      .move(file.slice(bucket.length + 1), held, { destinationBucket: 'removed-content' });
    expect(error).toBeNull();
    return held;
  };
  /** Posts a photo, and answers with the post and the photo's file. */
  const say = async (as: TestUser, under: object = {}, path = `${as.id}/${randomUUID()}.webp`) => {
    const { data, error } = await as.client
      .from('posts')
      .insert({ body: '', photos: [{ path, width: 1, height: 1 }], ...under })
      .select('id')
      .single();
    if (error) throw error;
    return { id: data.id, file: `post-photos/${path}` };
  };
  /** Everything that goes with a post, a reel, an event or a profile. */
  const goes = async (kind: string, id: string, as = boss) =>
    (await as.client.rpc('files_of', { p_kind: kind, p_id: id })).data?.toSorted();
  const files = (...said: { file: string }[]) => said.map(({ file }) => file).toSorted();

  it('is found with its identical copies and the pages they are on, by the server only', async () => {
    const image = picture();
    const [asked, banner, photo, cover, other] = await Promise.all([
      upload(member, 'avatars', image),
      upload(colleague, 'avatars', image),
      upload(boss, 'post-photos', image),
      upload(member, 'reels', image),
      upload(member, 'avatars', picture()),
    ]);
    const [profile, { id: post }, reel] = await Promise.all([
      colleague.client
        .from('profiles')
        .update({ cover_path: banner })
        .eq('id', colleague.id)
        .select('username')
        .single(),
      say(boss, {}, photo),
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

    const username = profile.data?.username ?? '';
    const onProfile = `/u/${username}`;
    const elsewhere = [`/p/${post}`, `/reels/${reel.data?.id ?? ''}`];
    const copies = [onProfile, ...elsewhere].toSorted();
    expect(await places(`avatars/${asked}`)).toEqual({
      own: [inPublic(`avatars/${asked}`)],
      copies,
    });
    expect(await places(`avatars/${other}`)).toEqual({
      own: [inPublic(`avatars/${other}`)],
      copies: [],
    });
    expect(await places('avatars/nothing/here.webp')).toEqual({ own: [], copies: [] });
    // A reel's cover is often a plain frame, the same as another's: it says nothing about copies.
    expect(await places(`reels/${cover}`)).toEqual({
      own: [`/reels/${reel.data?.id ?? ''}`],
      copies: [],
    });
    expect(await goes('profile', username)).toEqual([`avatars/${banner}`]);

    // Out of public reach, a file is nobody's copy anymore, and its own copies are still found.
    const { id } = await ask();
    const held = await hold(`avatars/${asked}`, id);
    expect(await places(`avatars/${banner}`)).toEqual({
      own: [onProfile],
      copies: elsewhere.toSorted(),
    });
    expect(await places(`removed-content/${held}`)).toEqual({ own: [], copies });
    for (const client of [anon(), member.client, boss.client]) {
      const answers = await Promise.all([
        client.rpc('places_of_files', { p_files: [`avatars/${banner}`] }),
        client.rpc('held_for_removal', { p_id: id }),
      ]);
      expect(answers.map(({ error }) => error?.code)).toEqual(['42501', '42501']);
    }
    await admin.storage.from('removed-content').remove([held]);
  });

  it('goes with everything said under it, and only an admin is told what that is', async () => {
    const post = await say(member);
    const reply = await say(colleague, { reply_to_id: post.id });
    const deeper = await say(member, { reply_to_id: reply.id });
    expect(await goes('post', post.id)).toEqual(files(post, reply, deeper));
    expect(await goes('post', deeper.id)).toEqual(files(deeper));
    expect(await goes('post', post.id, member)).toBeUndefined();
    expect((await anon().rpc('files_of', { p_kind: 'post', p_id: post.id })).error?.code).toBe(
      '42501',
    );

    const video = `${member.id}/${randomUUID()}`;
    const { data: reel } = await member.client
      .from('reels')
      .insert({
        video_path: `${video}.mp4`,
        poster_path: `${video}.webp`,
        width: 1,
        height: 1,
        duration_seconds: 1,
      })
      .select('id')
      .single();
    const reelId = reel?.id ?? '';
    const comment = await say(colleague, { reel_id: reelId });
    const answer = await say(member, { reply_to_id: comment.id });
    expect(await goes('reel', reelId)).toEqual(
      [...files(comment, answer), `reels/${video}.mp4`, `reels/${video}.webp`].toSorted(),
    );

    const { data: event } = await member.client
      .from('events')
      .insert({
        title: 'Cars & Coffee',
        starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        timezone: 'America/Chicago',
        venue_name: 'Coffee shop',
        postal_code: '78701',
      })
      .select('id')
      .single();
    const eventId = event?.id ?? '';
    expect(await goes('event', eventId)).toEqual([]);
    const talk = await say(colleague, { event_id: eventId });
    expect(await goes('event', eventId)).toEqual(files(talk));
    expect(await goes('event', post.id)).toBeUndefined();
  });

  it('is found in what a report took down, with the copies left', async () => {
    const image = picture();
    const [path, copy] = await Promise.all([
      upload(member, 'post-photos', image),
      upload(colleague, 'avatars', image),
    ]);
    const post = await say(member, {}, path);
    const { data: report } = await colleague.client
      .from('reports')
      .insert({ target_type: 'post', target_id: post.id, reason: 'spam' })
      .select('id')
      .single();
    const held = await hold(post.file, report?.id ?? '');
    await boss.client.from('posts').delete().eq('id', post.id);
    const now = `removed-content/${held}`;
    expect(await goes('post', post.id)).toEqual([now]);
    expect(await places(now)).toEqual({ own: [], copies: [inPublic(`avatars/${copy}`)] });
    await admin.storage.from('removed-content').remove([held]);
    expect(await goes('post', post.id)).toBeUndefined();
  });

  it('goes with its cover when it is a video in a shop’s portfolio', async () => {
    const shop = await createServiceShop(member);
    const stored = async (bucket: 'shop-videos' | 'shop-photos', type: string) =>
      (await uploadViaReservation(member, bucket, shop, new Blob([randomBytes(600)], { type })))
        .path ?? '';
    const [video, cover] = await Promise.all([
      stored('shop-videos', 'video/mp4'),
      stored('shop-photos', 'image/webp'),
    ]);
    const { error } = await member.client.rpc('add_shop_portfolio_video', {
      p_dealership_id: shop,
      p_video_path: video,
      p_poster_path: cover,
      p_width: 1080,
      p_height: 1920,
      p_duration_seconds: 5,
    });
    expect(error).toBeNull();
    const both = [`shop-photos/${cover}`, `shop-videos/${video}`];
    for (const file of both)
      expect((await places(file)).own?.toSorted()).toEqual(both.map(inPublic));
  });

  it('is deleted with the request, unless the person shown was under 18', async () => {
    const [adult, minor] = await Promise.all([ask(), ask(undefined, true)]);
    const held = async ({ id }: { id: string }) =>
      (await admin.rpc('held_for_removal', { p_id: id })).data;
    const kept = await Promise.all(
      [adult, minor].map(async ({ id }) =>
        hold(`avatars/${await upload(member, 'avatars', picture())}`, id),
      ),
    );
    expect(await held(adult)).toEqual([kept[0]]);
    expect(await held(minor)).toEqual([]);

    // The admin says so too, where whoever asked didn't.
    await boss.client.rpc('close_removal_request', {
      p_id: adult.id,
      p_taken_down: true,
      p_note: '',
      p_minor: true,
    });
    expect(await held(adult)).toEqual([]);
    await admin.storage.from('removed-content').remove(kept);
  });
});
