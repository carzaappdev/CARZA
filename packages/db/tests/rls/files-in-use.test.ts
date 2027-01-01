import { afterAll, describe, expect, it } from 'vitest';
import { getFilesInUse, getFilesTakenDown, getMissingFiles } from '../../src';
import {
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createListing,
  createUser,
  query,
  uploadViaReservation,
} from './helpers';

afterAll(cleanup);

// The backup (apps/web/src/lib/backup.ts) keeps the files this names, and lets go of all others.
describe('the files in use', () => {
  it('are those that something on Carza shows, with what storage knows of each', async () => {
    const member = await createUser('filesowner');
    const photo = new Blob(['a photo'], { type: 'image/webp' });
    const { path } = await uploadViaReservation(member, 'post-photos', member.id, photo);
    const file = `post-photos/${path}`;
    const find = async (list = getFilesInUse) => (await list(admin)).find((f) => f.file === file);
    expect(await find()).toBeUndefined();

    const { data: post, error } = await member.client
      .from('posts')
      .insert({ body: '', photos: [{ path, width: 1, height: 1 }] })
      .select('id')
      .single();
    expect(error).toBeNull();
    expect(await find()).toEqual({ file, bytes: photo.size, type: 'image/webp' });
    expect(await find(getMissingFiles)).toBeUndefined();

    // Taken down by Carza: held, and not to be put back while the post still points to it. A removal
    // request takes over what a report had held.
    const held = `${post?.id}/${file}`;
    const over = `${member.id}/removed-content/${held}`;
    const removed = admin.storage.from('removed-content');
    const isDown = async () => (await getFilesTakenDown(admin)).includes(file);
    expect(await isDown()).toBe(false);
    await admin.storage
      .from('post-photos')
      .move(path ?? '', held, { destinationBucket: 'removed-content' });
    expect([await find(), await isDown()]).toEqual([undefined, true]);
    await removed.move(held, over);
    expect([await find(), await isDown()]).toEqual([undefined, true]);
    await removed.remove([over]);

    const lost = { file, bytes: null, type: null };
    expect(await find()).toEqual(lost);
    expect(await find(getMissingFiles)).toEqual(lost);

    await admin
      .from('posts')
      .delete()
      .eq('id', post?.id ?? '');
    expect(await find()).toBeUndefined();
  });

  it('don’t include the photos of a car that is off Carza for good', async () => {
    const seller = await createUser('filesseller');
    const { listingId } = await createListing(seller);
    const isUsed = async () =>
      (await getFilesInUse(admin)).some((used) =>
        used.file.includes(`listing-photos/${listingId}`),
      );
    expect(await isUsed()).toBe(true);
    await admin.from('listings').update({ status: 'removed' }).eq('id', listingId);
    expect(await isUsed()).toBe(false);
  });

  it('are nobody’s business but the server’s', async () => {
    const boss = await createCarzaAdmin('filesboss');
    for (const client of [anon(), boss.client])
      for (const list of ['files_in_use', 'files_taken_down'] as const)
        expect((await client.rpc(list)).error?.code).toBe('42501');
  });

  // A new column that holds a file goes into the function as well, or the backup leaves its files out.
  it('come from every column that holds one', async () => {
    const left = await query<{ place: string }>(`
      select c.relname || '.' || a.attname as place
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0
        and a.attname ~ '(paths?|photos?|photo_(front|rear|side|top))$'
        and not exists (
          select from regexp_split_to_table(
            (select prosrc from pg_proc where oid = 'public.files_in_use'::regproc), 'union') as part
          where part ~ ('public\\.' || c.relname || '\\M') and part ~ ('\\m' || a.attname || '\\M'))
      order by 1`);
    expect(left.map(({ place }) => place)).toEqual([
      'dealer_documents.storage_path', // a business's private papers, which the backup leaves out
      'parts.photo', // a picture that is part of the app itself
    ]);
  });
});
