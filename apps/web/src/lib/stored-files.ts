import 'server-only';
import type { TypedClient } from '@carza/db';

/**
 * Removes every file in a folder (ours are flat: `{id}/{file}`), and answers with them, each as
 * "<bucket>/<path>". Null if any of it could not be listed or removed. Bounded: at most 5,000 files, so
 * a stuck listing can't spin forever.
 */
export async function emptyFolder(admin: TypedClient, bucket: string, folder: string) {
  const store = admin.storage.from(bucket);
  const removed: string[] = [];
  for (let page = 0; page < 50; page++) {
    const { data: files, error: listError } = await store.list(folder, { limit: 100 });
    if (listError) return null;
    if (!files.length) return removed;
    const paths = files.map((f) => `${folder}/${f.name}`);
    const { error } = await store.remove(paths);
    if (error) return null;
    removed.push(...paths.map((path) => `${bucket}/${path}`));
  }
  return null;
}
