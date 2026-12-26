import type { TypedClient } from '../index';
import { allRows } from './all-rows';

/** A file that something on Carza uses, named "<bucket>/<path>". */
export type FileInUse = {
  file: string;
  /** Null, as its type is, when storage doesn't have it: whatever uses it shows a hole in its place. */
  bytes: number | null;
  type: string | null;
};

/** All of them, for the backup. Only the server's own key may ask. */
export const getFilesInUse = (admin: TypedClient): Promise<FileInUse[]> =>
  allRows((from, to) =>
    admin.rpc('files_in_use', undefined, { count: 'exact' }).order('file').range(from, to),
  );

/** What Carza took down, by the names it had in public. */
export const getFilesTakenDown = async (admin: TypedClient): Promise<string[]> => {
  const rows = await allRows((from, to) =>
    admin.rpc('files_taken_down', undefined, { count: 'exact' }).order('file').range(from, to),
  );
  return rows.map(({ file }) => file);
};

/** Those in use that storage doesn't have. */
export const getMissingFiles = (admin: TypedClient): Promise<FileInUse[]> =>
  allRows((from, to) =>
    admin
      .rpc('files_in_use', undefined, { count: 'exact' })
      .is('bytes', null)
      .order('file')
      .range(from, to),
  );
