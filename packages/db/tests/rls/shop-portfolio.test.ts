import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createServiceShop,
  createUser,
  setServiceShop,
  uploadViaReservation,
  type TestUser,
} from './helpers';

// A service shop's portfolio: up to 24 photos and videos of its work, on its page. Only the owner and
// admins of an APPROVED shop (paused or not) add, reorder and remove them; everyone sees a listed
// shop's portfolio, and nobody but its team and Carza sees one that is not listed. Every test makes its
// own shop; the people below only ever look or try, and never change anything that lasts.

type Client = TestUser['client'];

let carza: TestUser;
/** Signed in, and a member of no business. */
let member: TestUser;
/** The owner of another approved shop. */
let rivalOwner: TestUser;
let rival: string;

beforeAll(async () => {
  [carza, member, rivalOwner] = await Promise.all([
    createCarzaAdmin('pfcarza'),
    createUser('pfmember'),
    createUser('pfrival'),
  ]);
  rival = await createServiceShop(rivalOwner);
});
afterAll(cleanup);

/** A shop of its own with an owner, an admin and a member of staff; approved and listed by default. */
const newShop = async (state: { status?: 'verified' | 'pending'; paused?: boolean } = {}) => {
  const [owner, shopAdmin, staff] = await Promise.all([
    createUser('pfowner'),
    createUser('pfadmin'),
    createUser('pfstaff'),
  ]);
  const id = await createServiceShop(owner, state);
  await Promise.all([addMember(id, shopAdmin, 'admin'), addMember(id, staff, 'staff')]);
  return { id, owner, shopAdmin, staff };
};

const photoPath = (shop: string, ext = 'jpg') => `${shop}/${randomUUID()}.${ext}`;
const videoPath = (shop: string, ext = 'mp4') => `${shop}/${randomUUID()}.${ext}`;

const addPhotos = (as: Client, shop: string, paths: string[], sizes: object = {}) =>
  as.rpc('add_shop_portfolio_photos', { p_dealership_id: shop, p_paths: paths, ...sizes });
const somePhotos = (shop: string, n: number) => Array.from({ length: n }, () => photoPath(shop));

const addVideo = (as: Client, shop: string, overrides: object = {}) =>
  as.rpc('add_shop_portfolio_video', {
    p_dealership_id: shop,
    p_video_path: videoPath(shop),
    p_poster_path: photoPath(shop),
    p_width: 1080,
    p_height: 1920,
    p_duration_seconds: 42.5,
    ...overrides,
  });

const reorder = (as: Client, shop: string, ids: string[]) =>
  as.rpc('reorder_shop_portfolio', { p_dealership_id: shop, p_item_ids: ids });

const removeItem = (as: Client, item: string) =>
  as.rpc('remove_shop_portfolio_item', { p_item_id: item });

/** Deletes one item directly, answering with the ids of the rows that went. */
const deleteRow = async (as: Client, item: string) =>
  ((await as.from('service_shop_portfolio').delete().eq('id', item).select('id')).data ?? []).map(
    (r) => r.id,
  );

/** What the table holds for a shop, in order (read past RLS, to check what was written). */
const stored = async (shop: string) => {
  const { data, error } = await admin
    .from('service_shop_portfolio')
    .select('id, kind, storage_path, poster_path, width, height, duration_seconds, position')
    .eq('dealership_id', shop)
    .order('position');
  if (error) throw error;
  return data;
};

/** The ids of a shop's items that `as` can see. */
const seen = async (as: Client, shop: string) =>
  ((await as.from('service_shop_portfolio').select('id').eq('dealership_id', shop)).data ?? []).map(
    (r) => r.id,
  );

const photoRow = (shop: string, extra: Record<string, unknown> = {}) => ({
  dealership_id: shop,
  kind: 'photo',
  storage_path: photoPath(shop),
  position: 0,
  ...extra,
});
const videoRow = (shop: string, extra: Record<string, unknown> = {}) => ({
  dealership_id: shop,
  kind: 'video',
  storage_path: videoPath(shop),
  poster_path: photoPath(shop),
  width: 1080,
  height: 1920,
  duration_seconds: 30,
  position: 0,
  ...extra,
});

const slot = (as: Client, bucket: string, target: string, type: string) =>
  as.rpc('reserve_upload', { p_bucket: bucket, p_target_id: target, p_content_type: type });

describe('adding to a portfolio', () => {
  it('the owner and an admin of an approved shop add photos, in order with their sizes, and a video', async () => {
    const { id, owner, shopAdmin } = await newShop();
    const photos = somePhotos(id, 3);
    const added = await addPhotos(owner.client, id, photos, {
      p_widths: [1600, 1200, 800],
      p_heights: [1200, 1600, 600],
    });
    expect(added.error).toBeNull();
    const poster = photoPath(id, 'webp');
    const clip = videoPath(id, 'mov');
    const video = await addVideo(shopAdmin.client, id, {
      p_video_path: clip,
      p_poster_path: poster,
      p_duration_seconds: 179.25,
    });
    expect(video.error).toBeNull();
    expect(video.data).toMatch(/^[0-9a-f-]{36}$/);

    expect(await stored(id)).toEqual([
      ...photos.map((storage_path, n) => ({
        id: expect.any(String),
        kind: 'photo',
        storage_path,
        poster_path: null,
        width: [1600, 1200, 800][n],
        height: [1200, 1600, 600][n],
        duration_seconds: null,
        position: n,
      })),
      {
        id: video.data,
        kind: 'video',
        storage_path: clip,
        poster_path: poster,
        width: 1080,
        height: 1920,
        duration_seconds: 179.25,
        position: 3,
      },
    ]);
  });

  it('staff, another shop’s owner, a member and anon cannot add, through the functions or directly', async () => {
    const { id, staff } = await newShop();
    for (const [who, as] of [
      ['staff', staff],
      ['rival', rivalOwner],
      ['member', member],
    ] as const) {
      expect((await addPhotos(as.client, id, somePhotos(id, 1))).error?.code, who).toBe('P0002');
      expect((await addVideo(as.client, id)).error?.code, who).toBe('P0002');
      const direct = await as.client.from('service_shop_portfolio').insert(photoRow(id));
      expect(direct.error?.code, who).toBe('42501');
    }
    expect((await addPhotos(anon(), id, somePhotos(id, 1))).error?.code).toBe('42501');
    expect((await addVideo(anon(), id)).error?.code).toBe('42501');
    expect((await anon().from('service_shop_portfolio').insert(photoRow(id))).error?.code).toBe(
      '42501',
    );
    expect(await stored(id)).toEqual([]);
  });
});

describe('only an approved shop', () => {
  it('a pending shop’s owner cannot add, and gets no upload slot', async () => {
    const { id, owner } = await newShop({ status: 'pending' });
    expect((await addPhotos(owner.client, id, somePhotos(id, 1))).error?.code).toBe('P0002');
    expect((await addVideo(owner.client, id)).error?.code).toBe('P0002');
    expect(
      (await owner.client.from('service_shop_portfolio').insert(photoRow(id))).error?.code,
    ).toBe('42501');
    expect((await slot(owner.client, 'shop-photos', id, 'image/jpeg')).error?.code).toBe('42501');
    expect((await slot(owner.client, 'shop-videos', id, 'video/mp4')).error?.code).toBe('42501');
    expect(await stored(id)).toEqual([]);
  });

  it('a suspended shop’s owner cannot add', async () => {
    const { id, owner } = await newShop();
    await setServiceShop(id, 'suspended');
    expect((await addPhotos(owner.client, id, somePhotos(id, 1))).error?.code).toBe('P0002');
    expect((await addVideo(owner.client, id)).error?.code).toBe('P0002');
    expect(
      (await owner.client.from('service_shop_portfolio').insert(photoRow(id))).error?.code,
    ).toBe('42501');
    expect(await stored(id)).toEqual([]);
  });

  it('a paused shop’s owner still can: pausing hides the listing, it does not freeze it', async () => {
    const { id, owner } = await newShop({ paused: true });
    expect((await addPhotos(owner.client, id, somePhotos(id, 2))).error).toBeNull();
    expect((await addVideo(owner.client, id)).error).toBeNull();
    expect((await stored(id)).map((r) => r.kind)).toEqual(['photo', 'photo', 'video']);
  });
});

describe('seeing a portfolio', () => {
  it('a listed shop’s items are seen by anyone, signed in or not', async () => {
    const { id, owner, staff } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    await addVideo(owner.client, id);
    const ids = (await stored(id)).map((r) => r.id).sort();
    for (const reader of [anon(), member.client, rivalOwner.client, staff.client, carza.client])
      expect((await seen(reader, id)).sort()).toEqual(ids);
  });

  it('a pending, paused or suspended shop’s items are seen by its own team and Carza only', async () => {
    const { id, owner, shopAdmin, staff } = await newShop({ status: 'pending' });
    // Put there as the database owner: a pending shop cannot add anything itself.
    const { error } = await admin.from('service_shop_portfolio').insert(photoRow(id));
    expect(error).toBeNull();
    const [item] = (await stored(id)).map((r) => r.id);

    for (const [status, paused] of [
      ['pending', false],
      ['verified', true],
      ['suspended', false],
    ] as const) {
      await setServiceShop(id, status, paused);
      const state = paused ? 'paused' : status;
      for (const stranger of [anon(), member.client, rivalOwner.client])
        expect(await seen(stranger, id), state).toEqual([]);
      for (const insider of [owner.client, shopAdmin.client, staff.client, carza.client])
        expect(await seen(insider, id), state).toEqual([item]);
    }
  });
});

describe('what an item can be', () => {
  it('refuses paths outside the shop’s folder, the wrong kind of file, and a video missing its details', async () => {
    const { id, owner } = await newShop();
    const insert = (row: Record<string, unknown>) =>
      owner.client.from('service_shop_portfolio').insert(row as never);
    const refused: [string, Record<string, unknown>][] = [
      ['photo in another shop’s folder', photoRow(id, { storage_path: photoPath(rival) })],
      [
        'photo path that climbs',
        photoRow(id, { storage_path: `${id}/../${rival}/${randomUUID()}.jpg` }),
      ],
      [
        'photo path that climbs, encoded',
        photoRow(id, { storage_path: `${id}/%2e%2e/${randomUUID()}.jpg` }),
      ],
      ['photo with a video’s path', photoRow(id, { storage_path: videoPath(id) })],
      ['photo with a poster', photoRow(id, { poster_path: photoPath(id) })],
      ['photo with a duration', photoRow(id, { duration_seconds: 10 })],
      ['video without a poster', videoRow(id, { poster_path: null })],
      ['video with a poster in another folder', videoRow(id, { poster_path: photoPath(rival) })],
      ['video with a photo’s path', videoRow(id, { storage_path: photoPath(id) })],
      ['video with no width', videoRow(id, { width: null })],
      ['video with no height', videoRow(id, { height: null })],
      ['video with no duration', videoRow(id, { duration_seconds: null })],
      ['video of 0 seconds', videoRow(id, { duration_seconds: 0 })],
      ['video of 181.5 seconds', videoRow(id, { duration_seconds: 181.5 })],
      ['position 24', photoRow(id, { position: 24 })],
      ['position -1', photoRow(id, { position: -1 })],
      ['another kind', photoRow(id, { kind: 'audio' })],
    ];
    for (const [what, row] of refused) expect((await insert(row)).error?.code, what).toBe('23514');
    // Through the functions, too.
    expect((await addPhotos(owner.client, id, [photoPath(rival)])).error?.code).toBe('23514');
    expect(
      (await addVideo(owner.client, id, { p_poster_path: photoPath(rival) })).error?.code,
    ).toBe('23514');
    expect((await addVideo(owner.client, id, { p_duration_seconds: 181.5 })).error?.code).toBe(
      '23514',
    );
    expect(await stored(id)).toEqual([]);

    // Three minutes and the second of slack are fine.
    expect((await insert(videoRow(id, { duration_seconds: 181 }))).error).toBeNull();
    expect((await stored(id)).map((r) => r.duration_seconds)).toEqual([181]);
  });

  it('holds each file once', async () => {
    const { id, owner } = await newShop();
    const path = photoPath(id);
    expect((await addPhotos(owner.client, id, [path])).error).toBeNull();
    expect((await addPhotos(owner.client, id, [path])).error?.code).toBe('23505');
    expect((await addPhotos(owner.client, id, [photoPath(id)].concat(path))).error?.code).toBe(
      '23505',
    );
    const poster = photoPath(id);
    expect((await addVideo(owner.client, id, { p_poster_path: poster })).error).toBeNull();
    expect((await addVideo(owner.client, id, { p_poster_path: poster })).error?.code).toBe('23505');
    expect(await stored(id)).toHaveLength(2);
  });
});

describe('the cap of 24', () => {
  it('24 items fit; the 25th is refused, a photo or a video', async () => {
    const { id, owner } = await newShop();
    expect((await addPhotos(owner.client, id, somePhotos(id, 23))).error).toBeNull();
    expect((await addVideo(owner.client, id)).error).toBeNull();
    const photo = await addPhotos(owner.client, id, somePhotos(id, 1));
    expect(photo.error?.code).toBe('CZ409');
    expect(photo.error?.message).toBe('A portfolio can have up to 24 photos and videos.');
    const video = await addVideo(owner.client, id);
    expect(video.error?.code).toBe('CZ409');
    expect(video.error?.message).toBe('A portfolio can have up to 24 photos and videos.');
    expect((await stored(id)).map((r) => r.position)).toEqual(
      Array.from({ length: 24 }, (_, n) => n),
    );
  });

  it('a batch that would go over is refused whole', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 20));
    expect((await addPhotos(owner.client, id, somePhotos(id, 5))).error?.code).toBe('CZ409');
    expect(await stored(id)).toHaveLength(20);
  });

  it('one call takes between 1 and 24 photos', async () => {
    const { id, owner } = await newShop();
    expect((await addPhotos(owner.client, id, somePhotos(id, 25))).error?.code).toBe('22023');
    expect((await addPhotos(owner.client, id, [])).error?.code).toBe('22023');
    expect(await stored(id)).toEqual([]);
    expect((await addPhotos(owner.client, id, somePhotos(id, 24))).error).toBeNull();
  });
});

describe('removing an item', () => {
  it('leaves no gap: the ones after it move up, in the same order', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 3));
    await addVideo(owner.client, id);
    await addPhotos(owner.client, id, somePhotos(id, 1));
    const before = (await stored(id)).map((r) => r.id);
    const gone = before[1]!;
    const del = await owner.client
      .from('service_shop_portfolio')
      .delete()
      .eq('id', gone)
      .select('id');
    expect(del.data).toEqual([{ id: gone }]);
    const after = await stored(id);
    expect(after.map((r) => r.id)).toEqual(before.filter((x) => x !== gone));
    expect(after.map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });

  it('frees a place at once: a full portfolio that loses one takes one more', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 24));
    const middle = (await stored(id))[10]!.id;
    await owner.client.from('service_shop_portfolio').delete().eq('id', middle);
    const last = photoPath(id);
    expect((await addPhotos(owner.client, id, [last])).error).toBeNull();
    const after = await stored(id);
    expect(after.map((r) => r.position)).toEqual(Array.from({ length: 24 }, (_, n) => n));
    expect(after[23]!.storage_path).toBe(last);
    expect(after.map((r) => r.id)).not.toContain(middle);
  });

  it('is for the owner and admins; staff, another shop, a member and anon remove nothing', async () => {
    const { id, owner, shopAdmin, staff } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 4));
    const [a, b, ...rest] = (await stored(id)).map((r) => r.id);

    for (const [who, as] of [
      ['staff', staff.client],
      ['rival', rivalOwner.client],
      ['member', member.client],
      ['anon', anon()],
    ] as const) {
      const del = await as
        .from('service_shop_portfolio')
        .delete()
        .eq('dealership_id', id)
        .select('id');
      expect(del.data ?? [], who).toEqual([]);
    }
    expect(await stored(id)).toHaveLength(4);

    expect(
      (await owner.client.from('service_shop_portfolio').delete().eq('id', a!).select('id')).data,
    ).toEqual([{ id: a }]);
    expect(
      (await shopAdmin.client.from('service_shop_portfolio').delete().eq('id', b!).select('id'))
        .data,
    ).toEqual([{ id: b }]);
    expect((await stored(id)).map((r) => r.id)).toEqual(rest);
  });
});

describe('removing an item through remove_shop_portfolio_item', () => {
  it('the owner and an admin each remove one: it answers with exactly that row, and the ones after it move up', async () => {
    const { id, owner, shopAdmin } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 3));
    await addVideo(owner.client, id);
    await addPhotos(owner.client, id, somePhotos(id, 1));
    const before = await stored(id);

    for (const [as, at] of [
      [owner, 1],
      [shopAdmin, 2],
    ] as const) {
      const rows = await stored(id);
      const gone = rows[at]!;
      const { data, error } = await removeItem(as.client, gone.id);
      expect(error).toBeNull();
      expect(data).toEqual([{ ...gone, dealership_id: id, created_at: expect.any(String) }]);
      const after = await stored(id);
      expect(after.map((r) => r.id)).toEqual(rows.map((r) => r.id).filter((x) => x !== gone.id));
      expect(after.map((r) => r.position)).toEqual(after.map((_, n) => n));
    }
    // The owner took the photo at 1; the admin then took the video (at 2 by then).
    expect((await stored(id)).map((r) => r.id)).toEqual(
      [before[0]!, before[2]!, before[4]!].map((r) => r.id),
    );
  });

  it('a video comes back with its poster, so both files can be deleted', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 1));
    const poster = photoPath(id);
    const clip = videoPath(id);
    const video = await addVideo(owner.client, id, { p_video_path: clip, p_poster_path: poster });
    const { data, error } = await removeItem(owner.client, video.data!);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({
      id: video.data,
      kind: 'video',
      storage_path: clip,
      poster_path: poster,
    });
    expect((await stored(id)).map((r) => r.kind)).toEqual(['photo']);
  });

  it('an item that is not there: no error, nothing back, nothing changes', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const before = await stored(id);
    const { data, error } = await removeItem(owner.client, randomUUID());
    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(await stored(id)).toEqual(before);
  });

  it('staff, another shop’s owner and a member are told the shop is not found; anon cannot call it', async () => {
    const { id, owner, staff } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const before = await stored(id);
    const item = before[0]!.id;
    for (const [who, as] of [
      ['staff', staff],
      ['rival', rivalOwner],
      ['member', member],
    ] as const) {
      const { data, error } = await removeItem(as.client, item);
      expect(error?.code, who).toBe('P0002');
      expect(error?.message, who).toBe('Shop not found');
      expect(data, who).toBeNull();
      expect(await stored(id), who).toEqual(before);
    }
    expect((await removeItem(anon(), item)).error?.code).toBe('42501');
    expect(await stored(id)).toEqual(before);
  });

  it('a pending or a suspended shop’s owner cannot remove through it, and the item stays', async () => {
    const [pending, suspended] = await Promise.all([newShop({ status: 'pending' }), newShop()]);
    // Put there as the database owner: a pending shop cannot add anything itself.
    const put = await admin.from('service_shop_portfolio').insert(photoRow(pending.id));
    expect(put.error).toBeNull();
    await addPhotos(suspended.owner.client, suspended.id, somePhotos(suspended.id, 1));
    await setServiceShop(suspended.id, 'suspended');

    for (const [state, shop] of [
      ['pending', pending],
      ['suspended', suspended],
    ] as const) {
      const before = await stored(shop.id);
      expect(before, state).toHaveLength(1);
      // Its own team still sees the item and the shop, so the refusal is the lock on the shop.
      expect(await seen(shop.owner.client, shop.id), state).toEqual([before[0]!.id]);
      const { error } = await removeItem(shop.owner.client, before[0]!.id);
      expect(error?.code, state).toBe('P0002');
      expect(await deleteRow(shop.owner.client, before[0]!.id), state).toEqual([]);
      expect(await stored(shop.id), state).toEqual(before);
    }
  });

  it('writes one line in the record for each removal', async () => {
    const { id, owner, shopAdmin } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    await addVideo(owner.client, id);
    const [photo, , video] = (await stored(id)).map((r) => r.id);
    await removeItem(owner.client, photo!);
    await removeItem(shopAdmin.client, video!);
    // Nothing there: no line.
    await removeItem(owner.client, photo!);

    const { data } = await owner.client
      .from('dealership_audit_log')
      .select('action, actor_id, detail, data')
      .eq('dealership_id', id)
      .eq('action', 'service_shop.portfolio_removed')
      .order('id');
    expect(data).toEqual([
      {
        action: 'service_shop.portfolio_removed',
        actor_id: owner.id,
        detail: '1 photo',
        data: { photos: 1, videos: 0 },
      },
      {
        action: 'service_shop.portfolio_removed',
        actor_id: shopAdmin.id,
        detail: '1 video',
        data: { photos: 0, videos: 1 },
      },
    ]);
  });
});

describe('a Carza admin who is not on the shop’s team', () => {
  it('sees the portfolio but cannot add, reorder or remove, and gets no upload slot', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const before = await stored(id);
    const ids = before.map((r) => r.id);
    const unchanged = async (what: string) => expect(await stored(id), what).toEqual(before);

    expect((await seen(carza.client, id)).sort()).toEqual([...ids].sort());

    expect((await addPhotos(carza.client, id, somePhotos(id, 1))).error?.code).toBe('P0002');
    expect((await addVideo(carza.client, id)).error?.code).toBe('P0002');
    expect(
      (await carza.client.from('service_shop_portfolio').insert(photoRow(id, { position: 2 })))
        .error?.code,
    ).toBe('42501');
    await unchanged('add');

    expect((await reorder(carza.client, id, [...ids].reverse())).error?.code).toBe('P0002');
    const moved = await carza.client
      .from('service_shop_portfolio')
      .update({ position: 1 })
      .eq('id', ids[0]!)
      .select('id');
    expect(moved.data ?? []).toEqual([]);
    await unchanged('reorder');

    expect((await removeItem(carza.client, ids[0]!)).error?.code).toBe('P0002');
    expect(await deleteRow(carza.client, ids[0]!)).toEqual([]);
    await unchanged('remove');

    expect((await slot(carza.client, 'shop-photos', id, 'image/jpeg')).error?.code).toBe('42501');
    expect((await slot(carza.client, 'shop-videos', id, 'video/mp4')).error?.code).toBe('42501');
  });
});

describe('reordering', () => {
  it('the owner and an admin put the items in a new order', async () => {
    const { id, owner, shopAdmin } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 3));
    await addVideo(owner.client, id);
    const ids = (await stored(id)).map((r) => r.id);

    const reversed = [...ids].reverse();
    expect((await reorder(owner.client, id, reversed)).error).toBeNull();
    expect((await stored(id)).map((r) => r.id)).toEqual(reversed);
    expect((await stored(id)).map((r) => r.position)).toEqual([0, 1, 2, 3]);

    const videoFirst = [ids[3]!, ids[0]!, ids[1]!, ids[2]!];
    expect((await reorder(shopAdmin.client, id, videoFirst)).error).toBeNull();
    expect((await stored(id)).map((r) => r.id)).toEqual(videoFirst);
  });

  it('must name every item of this portfolio exactly once', async () => {
    const [{ id, owner }, other] = await Promise.all([newShop(), newShop()]);
    await addPhotos(owner.client, id, somePhotos(id, 2));
    await addPhotos(other.owner.client, other.id, somePhotos(other.id, 1));
    const [a, b] = (await stored(id)).map((r) => r.id);
    const [foreign] = (await stored(other.id)).map((r) => r.id);
    for (const bad of [[a!], [a!, a!], [a!, foreign!], [a!, b!, foreign!], [a!, b!, a!], []]) {
      const { error } = await reorder(owner.client, id, bad);
      expect(error?.code, JSON.stringify(bad)).toBe('22023');
    }
    expect((await stored(id)).map((r) => r.id)).toEqual([a, b]);
    expect(await stored(other.id)).toHaveLength(1);
  });

  it('is not for staff, another shop, a member or anon', async () => {
    const { id, owner, staff } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const ids = (await stored(id)).map((r) => r.id);
    const swapped = [...ids].reverse();
    for (const [who, as] of [
      ['staff', staff],
      ['rival', rivalOwner],
      ['member', member],
    ] as const)
      expect((await reorder(as.client, id, swapped)).error?.code, who).toBe('P0002');
    expect((await reorder(anon(), id, swapped)).error?.code).toBe('42501');
    for (const [who, as] of [
      ['staff', staff],
      ['rival', rivalOwner],
    ] as const) {
      const direct = await as.client
        .from('service_shop_portfolio')
        .update({ position: 5 })
        .eq('id', ids[0]!)
        .select('id');
      expect(direct.data ?? [], who).toEqual([]);
    }
    expect((await stored(id)).map((r) => r.id)).toEqual(ids);
  });

  it('directly, only the position can be changed', async () => {
    const [{ id, owner }, other] = await Promise.all([newShop(), newShop()]);
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const before = await stored(id);
    const first = before[0]!.id;
    const update = (values: Record<string, unknown>) =>
      owner.client
        .from('service_shop_portfolio')
        .update(values as never)
        .eq('id', first);
    for (const [column, value] of [
      ['storage_path', photoPath(id)],
      ['kind', 'video'],
      ['dealership_id', other.id],
      ['poster_path', photoPath(id)],
      ['width', 10],
    ] as const)
      expect((await update({ [column]: value })).error?.code, column).toBe('42501');
    expect(await stored(id)).toEqual(before);

    // The position is theirs to change, even onto a place another item holds.
    await addPhotos(owner.client, id, somePhotos(id, 1));
    const [a, b, c] = (await stored(id)).map((r) => r.id) as [string, string, string];
    const moved = await owner.client
      .from('service_shop_portfolio')
      .update({ position: 1 })
      .eq('id', a)
      .select('id');
    expect(moved.error).toBeNull();
    expect(moved.data).toEqual([{ id: a }]);
    const after = await stored(id);
    // Back in line: 0..n-1, no repeats, nothing lost.
    expect(after.map((r) => r.position)).toEqual([0, 1, 2]);
    expect(after.map((r) => r.id).sort()).toEqual([a, b, c].sort());
    // a and b both stood at 1 and were added in one call (the same created_at): the smaller id goes first.
    expect(after.map((r) => r.id)).toEqual([...[a, b].sort(), c]);
  });
});

describe('positions stay in line, whatever writes them', () => {
  const insertRow = (as: Client, row: Record<string, unknown>) =>
    as.from('service_shop_portfolio').insert(row as never);

  it('an item moved out of line comes back into line, and adding works again', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const [first, second] = (await stored(id)).map((r) => r.id);
    const moved = await owner.client
      .from('service_shop_portfolio')
      .update({ position: 23 })
      .eq('id', second!);
    expect(moved.error).toBeNull();
    // Still last, but at 1: no gap.
    expect((await stored(id)).map((r) => [r.id, r.position])).toEqual([
      [first, 0],
      [second, 1],
    ]);

    const photo = photoPath(id);
    expect((await addPhotos(owner.client, id, [photo])).error).toBeNull();
    const video = await addVideo(owner.client, id);
    expect(video.error).toBeNull();
    const after = await stored(id);
    expect(after.map((r) => r.position)).toEqual([0, 1, 2, 3]);
    expect(after[2]!.storage_path).toBe(photo);
    expect(after[3]!.id).toBe(video.data);
  });

  it('a direct insert out of line lands at the end; onto a taken place, after the item already there', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 2));
    const [a, b] = (await stored(id)).map((r) => r.id);

    const far = photoPath(id);
    expect(
      (await insertRow(owner.client, photoRow(id, { storage_path: far, position: 5 }))).error,
    ).toBeNull();
    let rows = await stored(id);
    expect(rows.map((r) => [r.id, r.position])).toEqual([
      [a, 0],
      [b, 1],
      [expect.any(String), 2],
    ]);
    expect(rows[2]!.storage_path).toBe(far);

    const taken = photoPath(id);
    expect(
      (await insertRow(owner.client, photoRow(id, { storage_path: taken, position: 0 }))).error,
    ).toBeNull();
    rows = await stored(id);
    // The older item keeps the earlier place; the new one follows it.
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2, 3]);
    expect(rows[0]!.id).toBe(a);
    expect(rows[1]!.storage_path).toBe(taken);
    expect(rows[2]!.id).toBe(b);
    expect(rows[3]!.storage_path).toBe(far);
  });

  it('a full portfolio takes no 25th item by direct insert, at any place', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 24));
    const before = await stored(id);
    for (let position = 0; position < 24; position++) {
      const { error } = await insertRow(owner.client, photoRow(id, { position }));
      expect(error?.code, `position ${position}`).toBe('23514');
    }
    const video = await insertRow(owner.client, videoRow(id, { position: 23 }));
    expect(video.error?.code).toBe('23514');
    expect(await stored(id)).toEqual(before);
  });
});

describe('the record and the allowance', () => {
  const record = async (as: TestUser, shop: string) =>
    (
      await as.client
        .from('dealership_audit_log')
        .select('action, entity_type, entity_id, actor_id, detail, data')
        .eq('dealership_id', shop)
        .like('action', 'service_shop.portfolio_%')
        .order('id')
    ).data ?? [];

  it('one line per change: three photos, a video, a new order, a removal (and nothing for the gap it closed)', async () => {
    const { id, owner, shopAdmin } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 3));
    expect(await record(owner, id)).toEqual([
      {
        action: 'service_shop.portfolio_added',
        entity_type: 'service_shop',
        entity_id: id,
        actor_id: owner.id,
        detail: '3 photos',
        data: { photos: 3, videos: 0 },
      },
    ]);

    await addVideo(shopAdmin.client, id);
    const ids = (await stored(id)).map((r) => r.id);
    await reorder(owner.client, id, [...ids].reverse());
    // From the middle, so the items after it really do move up.
    await owner.client.from('service_shop_portfolio').delete().eq('id', ids[1]!);
    expect((await stored(id)).map((r) => r.position)).toEqual([0, 1, 2]);

    const lines = await record(owner, id);
    expect(lines.map((r) => r.action)).toEqual([
      'service_shop.portfolio_added',
      'service_shop.portfolio_added',
      'service_shop.portfolio_reordered',
      'service_shop.portfolio_removed',
    ]);
    expect(lines[1]).toMatchObject({
      actor_id: shopAdmin.id,
      detail: '1 video',
      data: { photos: 0, videos: 1 },
    });
    expect(lines[2]).toMatchObject({ actor_id: owner.id, detail: null });
    expect(lines[3]).toMatchObject({
      actor_id: owner.id,
      detail: '1 photo',
      data: { photos: 1, videos: 0 },
    });
  });

  it('bringing positions into line writes nothing of its own: a direct move is one reorder, a direct insert one addition', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 3));
    const [first, , third] = (await stored(id)).map((r) => r.id);
    const lines = async () => (await record(owner, id)).map((r) => r.action);
    expect(await lines()).toEqual(['service_shop.portfolio_added']);

    // Out of line (brought back to 2), then onto a taken place (two rows at 0 until renumbered).
    await owner.client.from('service_shop_portfolio').update({ position: 23 }).eq('id', third!);
    expect(await lines()).toEqual([
      'service_shop.portfolio_added',
      'service_shop.portfolio_reordered',
    ]);
    await owner.client.from('service_shop_portfolio').update({ position: 0 }).eq('id', third!);
    expect(await lines()).toEqual([
      'service_shop.portfolio_added',
      'service_shop.portfolio_reordered',
      'service_shop.portfolio_reordered',
    ]);

    // Out of line, and onto a taken place: an addition each, and no reorder for the renumbering.
    await owner.client.from('service_shop_portfolio').insert(photoRow(id, { position: 9 }));
    await owner.client.from('service_shop_portfolio').insert(photoRow(id, { position: 0 }));
    const all = await record(owner, id);
    expect(all.map((r) => r.action)).toEqual([
      'service_shop.portfolio_added',
      'service_shop.portfolio_reordered',
      'service_shop.portfolio_reordered',
      'service_shop.portfolio_added',
      'service_shop.portfolio_added',
    ]);
    expect(all.slice(3).map((r) => r.detail)).toEqual(['1 photo', '1 photo']);
    expect((await stored(id)).map((r) => r.position)).toEqual([0, 1, 2, 3, 4]);
    expect((await stored(id)).map((r) => r.id)).toContain(first);
  });

  it('a change that fails leaves no line', async () => {
    const { id, owner } = await newShop();
    await addPhotos(owner.client, id, somePhotos(id, 24));
    await addPhotos(owner.client, id, somePhotos(id, 1));
    await addPhotos(owner.client, id, [photoPath(rival)]);
    expect((await record(owner, id)).map((r) => r.detail)).toEqual(['24 photos']);
  });

  // The counters themselves are in private.rate_limits, which the API does not reach. What can be seen
  // from outside is where the allowance runs out: 300 changes an hour per shop.
  it('a removal is never counted: an addition and a reorder leave 298 changes, whatever is removed, and removing still works after that', async () => {
    const hour = () => Math.floor(Date.now() / 3_600_000);
    // The hourly window starts again on the hour. A run that crosses it has counted nothing, so it is
    // made once more with a new shop: the second cannot cross it too.
    for (let again = false; ; again = true) {
      const started = hour();
      const { id, owner } = await newShop();
      expect((await addPhotos(owner.client, id, somePhotos(id, 4))).error).toBeNull();
      const ids = (await stored(id)).map((r) => r.id);
      expect((await reorder(owner.client, id, [...ids].reverse())).error).toBeNull();
      expect((await removeItem(owner.client, ids[0]!)).error).toBeNull();
      expect(await deleteRow(owner.client, ids[1]!)).toEqual([ids[1]]);
      const rest = (await stored(id)).map((r) => r.id);
      expect(rest).toHaveLength(2);

      let fitted = 0;
      let refusal: string | undefined;
      while (fitted < 400) {
        const { error } = await reorder(owner.client, id, fitted % 2 ? rest : [...rest].reverse());
        if (error) {
          refusal = error.code;
          break;
        }
        fitted++;
      }
      if (hour() !== started && !again) continue;
      expect(refusal).toBe('CZ429');
      expect(fitted).toBe(298);

      // Out of allowance, the shop can still take things down, both ways.
      expect((await removeItem(owner.client, rest[0]!)).data).toHaveLength(1);
      expect(await deleteRow(owner.client, rest[1]!)).toEqual([rest[1]]);
      expect(await stored(id)).toEqual([]);
      break;
    }
  }, 120_000);
});

describe('upload slots', () => {
  it('give an approved shop’s owner and admins a path in its folder: images for photos, videos for videos', async () => {
    const { id, owner, shopAdmin } = await newShop();
    for (const as of [owner, shopAdmin]) {
      for (const [type, ext] of [
        ['image/jpeg', 'jpg'],
        ['image/png', 'png'],
        ['image/webp', 'webp'],
      ] as const) {
        const { data, error } = await slot(as.client, 'shop-photos', id, type);
        expect(error, type).toBeNull();
        expect(data).toMatch(new RegExp(`^${id}/[0-9a-f-]{36}\\.${ext}$`));
      }
      const { data, error } = await slot(as.client, 'shop-videos', id, 'video/mp4');
      expect(error).toBeNull();
      expect(data).toMatch(new RegExp(`^${id}/[0-9a-f-]{36}\\.mp4$`));
    }
  });

  it('refuse the wrong kind of file for the bucket', async () => {
    const { id, owner } = await newShop();
    const dealerOwner = await createUser('pfdealer');
    const dealer = await createDealership(dealerOwner);
    const { listingId } = await createListing(dealerOwner, { dealershipId: dealer });
    for (const [bucket, target, type, as] of [
      ['shop-videos', id, 'image/jpeg', owner],
      ['shop-videos', id, 'image/png', owner],
      ['shop-videos', id, 'application/pdf', owner],
      ['shop-photos', id, 'video/mp4', owner],
      ['shop-photos', id, 'application/pdf', owner],
      ['listing-photos', listingId, 'video/mp4', dealerOwner],
    ] as const) {
      const { error } = await slot(as.client, bucket, target, type);
      expect(error?.code, `${type} into ${bucket}`).toBe('22023');
      expect(error?.message).toBe('Unsupported file type');
    }
  });

  it('are not for staff, another shop, a member or a pending shop’s owner', async () => {
    const [{ id, staff }, pending] = await Promise.all([newShop(), newShop({ status: 'pending' })]);
    for (const [who, as, target] of [
      ['staff', staff, id],
      ['rival', rivalOwner, id],
      ['member', member, id],
      ['pending owner', pending.owner, pending.id],
    ] as const) {
      expect((await slot(as.client, 'shop-photos', target, 'image/jpeg')).error?.code, who).toBe(
        '42501',
      );
      expect((await slot(as.client, 'shop-videos', target, 'video/mp4')).error?.code, who).toBe(
        '42501',
      );
    }
    expect((await slot(anon(), 'shop-photos', id, 'image/jpeg')).error?.code).toBe('42501');
  });

  it('answer as before for reels and listing photos', async () => {
    const reeler = await createUser('pfreeler');
    const reel = await slot(reeler.client, 'reels', reeler.id, 'video/mp4');
    expect(reel.error).toBeNull();
    expect(reel.data).toMatch(new RegExp(`^${reeler.id}/[0-9a-f-]{36}\\.mp4$`));
    expect((await slot(reeler.client, 'reels', member.id, 'video/mp4')).error?.code).toBe('42501');
    expect((await slot(reeler.client, 'post-photos', reeler.id, 'video/mp4')).error?.code).toBe(
      '22023',
    );

    const dealerOwner = await createUser('pfdealer2');
    const dealer = await createDealership(dealerOwner);
    const { listingId } = await createListing(dealerOwner, { dealershipId: dealer });
    const photo = await slot(dealerOwner.client, 'listing-photos', listingId, 'image/jpeg');
    expect(photo.error).toBeNull();
    expect(photo.data).toMatch(new RegExp(`^${listingId}/[0-9a-f-]{36}\\.jpg$`));
    expect((await slot(member.client, 'listing-photos', listingId, 'image/jpeg')).error?.code).toBe(
      '42501',
    );
  });
});

describe('the files', () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const mp4 = new Blob([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])], {
    type: 'video/mp4',
  });
  const exists = async (bucket: string, path: string) =>
    (await admin.storage.from(bucket).exists(path)).data;
  const listed = async (as: Client, bucket: string, shop: string) =>
    ((await as.storage.from(bucket).list(shop)).data ?? []).map((f) => `${shop}/${f.name}`);

  it('are seen and deleted by the shop’s owner and admins only, in both buckets', async () => {
    const { id, owner, shopAdmin, staff } = await newShop();
    const photo = await uploadViaReservation(owner, 'shop-photos', id, png);
    const video = await uploadViaReservation(shopAdmin, 'shop-videos', id, mp4);
    expect(photo.error).toBeNull();
    expect(video.error).toBeNull();
    const files = [
      ['shop-photos', photo.path!],
      ['shop-videos', video.path!],
    ] as const;

    for (const [bucket, path] of files) {
      for (const [who, as] of [
        ['staff', staff],
        ['rival', rivalOwner],
        ['member', member],
      ] as const) {
        expect(await listed(as.client, bucket, id), `${who} lists ${bucket}`).toEqual([]);
        const removed = await as.client.storage.from(bucket).remove([path]);
        expect(removed.data ?? [], `${who} removes from ${bucket}`).toEqual([]);
        expect(await exists(bucket, path)).toBe(true);
      }
      for (const as of [owner, shopAdmin])
        expect(await listed(as.client, bucket, id)).toEqual([path]);
    }

    const byOwner = await owner.client.storage.from('shop-photos').remove([photo.path!]);
    expect(byOwner.error).toBeNull();
    expect(byOwner.data).toHaveLength(1);
    const byAdmin = await shopAdmin.client.storage.from('shop-videos').remove([video.path!]);
    expect(byAdmin.error).toBeNull();
    expect(byAdmin.data).toHaveLength(1);
    expect(await exists('shop-photos', photo.path!)).toBe(false);
    expect(await exists('shop-videos', video.path!)).toBe(false);
  });

  it('a shop’s folder is closed to another shop’s owner and admins', async () => {
    const [mine, theirs] = await Promise.all([newShop(), newShop()]);
    const photo = await uploadViaReservation(mine.owner, 'shop-photos', mine.id, png);
    expect(photo.error).toBeNull();
    for (const as of [theirs.owner, theirs.shopAdmin]) {
      expect(await listed(as.client, 'shop-photos', mine.id)).toEqual([]);
      expect(
        (await as.client.storage.from('shop-photos').remove([photo.path!])).data ?? [],
      ).toEqual([]);
    }
    expect(await exists('shop-photos', photo.path!)).toBe(true);
  });

  it('a suspended shop’s owner and admins delete neither its items nor its files', async () => {
    const { id, owner, shopAdmin } = await newShop();
    const photo = await uploadViaReservation(owner, 'shop-photos', id, png);
    const video = await uploadViaReservation(owner, 'shop-videos', id, mp4);
    expect(photo.error).toBeNull();
    expect(video.error).toBeNull();
    await addPhotos(owner.client, id, [photo.path!]);
    await setServiceShop(id, 'suspended');
    const before = await stored(id);
    expect(before).toHaveLength(1);

    for (const [who, as] of [
      ['owner', owner],
      ['admin', shopAdmin],
    ] as const) {
      expect(await deleteRow(as.client, before[0]!.id), who).toEqual([]);
      expect((await removeItem(as.client, before[0]!.id)).error?.code, who).toBe('P0002');
      for (const [bucket, path] of [
        ['shop-photos', photo.path!],
        ['shop-videos', video.path!],
      ] as const) {
        const removed = await as.client.storage.from(bucket).remove([path]);
        expect(removed.data ?? [], `${who} removes from ${bucket}`).toEqual([]);
        expect(await exists(bucket, path), `${who}, ${bucket}`).toBe(true);
      }
    }
    expect(await stored(id)).toEqual(before);
  });
});
