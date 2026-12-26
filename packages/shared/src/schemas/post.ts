import { z } from 'zod';
import { LIMITS } from '../constants/limits';
import { usernameSchema } from './auth';
import { frameSchema } from './garage';

/** One photo on a post. The path must sit in the author's own folder (the database checks it too). */
export const postPhotoSchema = z.object({
  path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/),
  width: z.int().min(1).max(99999),
  height: z.int().min(1).max(99999),
});
export type PostPhoto = z.infer<typeof postPhotoSchema>;

export const createPostSchema = z
  .object({
    body: z.string().trim().max(LIMITS.postMaxLength, 'Posts can be up to 500 characters.'),
    photos: z.array(postPhotoSchema).max(LIMITS.postPhotosMax, 'Up to 4 photos per post.'),
    replyToId: z.guid().nullable(),
    eventId: z.guid().nullable().default(null),
    reelId: z.guid().nullable().default(null),
  })
  .refine((p) => p.body.length > 0 || p.photos.length > 0, {
    message: 'Write something or add a photo.',
    path: ['body'],
  })
  .refine((p) => [p.replyToId, p.eventId, p.reelId].filter(Boolean).length <= 1, {
    message: 'A post can reply to one thing at a time.',
  });
/** The storage paths in a post's stored `photos`, whatever the row holds: only well-formed entries count. */
export function postPhotoPaths(photos: unknown): string[] {
  return (Array.isArray(photos) ? photos : []).flatMap((p) =>
    p && typeof p === 'object' && 'path' in p && typeof p.path === 'string' ? [p.path] : [],
  );
}

export type CreatePostInput = z.infer<typeof createPostSchema>;

export const postIdSchema = z.object({ postId: z.guid() });

export const setPostLikedSchema = z.object({ postId: z.guid(), liked: z.boolean() });

export const setFollowingSchema = z.object({ userId: z.guid(), following: z.boolean() });

/** Where the next feed page starts: the last post seen (Following), or how many ranked posts were seen (For you). */
export const feedCursorSchema = z.object({
  feed: z.enum(['for-you', 'following']),
  before: z.iso.datetime({ offset: true }).nullable(),
  beforeId: z.guid().nullable(),
  offset: z.number().int().min(0).max(1000).optional(),
});

/** A people search: letters, numbers, spaces and underscores only (it goes into a PostgREST filter). */
export const peopleQuerySchema = z
  .string()
  .trim()
  .transform((q) =>
    q
      .replace(/^@/, '')
      .replace(/[^A-Za-z0-9_ ]/g, '')
      .slice(0, 30)
      .trim(),
  );
export type FeedCursor = z.infer<typeof feedCursorSchema>;

/** Ask for an upload slot for one post photo. */
export const reservePostPhotoSchema = z.object({
  contentType: z.enum(LIMITS.imageMimeTypes),
});

/** A picture in the member's own folder: `<their id>/<file id>.<type>`. Null takes it off. */
const ownPicture = z
  .string()
  .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/)
  .nullable();

/** Edit profile. */
export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'Add your name.')
    .max(60, 'Names can be up to 60 characters.'),
  username: usernameSchema,
  bio: z.string().trim().max(500, 'Bios can be up to 500 characters.'),
  avatarPath: ownPicture,
  /** The banner across the top of the profile. */
  coverPath: ownPicture,
  /** How the banner sits in its frame. Left out, a new banner is centred and an edit keeps its framing. */
  coverFrame: frameSchema.optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
