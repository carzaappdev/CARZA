import 'server-only';
import { after } from 'next/server';
import type { TypedClient } from '@carza/db';
import { clearImageCopies } from '@/lib/image-copies';

/**
 * Deletes files as whoever asks (Storage applies the bucket's rules), and the resized copies of the
 * pictures among them. For files that nothing shows anymore: one left behind costs a little storage, and
 * is logged, to be found. Answers whether all of them went.
 */
export async function deleteFiles(client: TypedClient, bucket: string, paths: string[]) {
  if (!paths.length) return true;
  const store = client.storage.from(bucket);
  const { data: gone, error } = await store.remove(paths);
  const all = !error && gone.length === paths.length;
  if (!all) console.error('files left behind', { bucket, paths });
  // Without an answer, any of them can be gone.
  const went = error ? paths : gone.map(({ name }) => name);
  // Starts now, and nobody waits for it: the files themselves come first when there are many.
  after(clearImageCopies(went.map((path) => `${bucket}/${path}`)));
  return all;
}

/**
 * Deletes every file in a folder (ours are flat: `{id}/{file}`), as `deleteFiles` does. Answers whether
 * it is empty. Bounded: at most 5,000 files, so a stuck listing can't spin forever.
 */
export async function emptyFolder(admin: TypedClient, bucket: string, folder: string) {
  for (let page = 0; page < 50; page++) {
    const { data: files, error } = await admin.storage.from(bucket).list(folder, { limit: 100 });
    if (error) return false;
    if (!files.length) return true;
    const paths = files.map(({ name }) => `${folder}/${name}`);
    if (!(await deleteFiles(admin, bucket, paths))) return false;
  }
  return false;
}

/**
 * Every file in a folder and in the folders inside it, as "<bucket>/<path>", with since when it is there.
 * Throws when one of them can't be read.
 */
export async function filesUnder(admin: TypedClient, bucket: string, folder: string) {
  const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000 });
  if (error) throw error;
  const files: { file: string; since: string | null }[] = [];
  for (const { id, name, updated_at: since } of data) {
    const path = `${folder}/${name}`;
    // A folder has no id.
    files.push(
      ...(id ? [{ file: `${bucket}/${path}`, since }] : await filesUnder(admin, bucket, path)),
    );
  }
  return files;
}
