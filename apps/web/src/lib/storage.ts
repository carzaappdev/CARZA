import { clientEnv } from '@/env/client';

export type PublicBucket =
  | 'listing-photos'
  | 'avatars'
  | 'post-photos'
  | 'reels'
  | 'shop-photos'
  | 'shop-videos'
  | 'part-photos';

/**
 * What a file was called in public: one that Carza took down is held as "removed-content/<id>/<that>",
 * and one that a removal request took over from a report has that twice.
 */
export const nameInPublic = (file: string) => file.replace(/^(removed-content\/[^/]+\/)+/, '');

/** Public URL for a file named "<bucket>/<path>". */
export const publicFileUrl = (file: string) =>
  `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${file}`;

/** Public URL for an object in one of the public buckets. */
export const publicStorageUrl = (bucket: PublicBucket, path: string) =>
  publicFileUrl(`${bucket}/${path}`);
