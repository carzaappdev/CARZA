import { LIMITS, type FeedCursor } from '@carza/shared';
import type { TypedClient } from '../index';
import { getPostsById, type PostView } from './posts';
import { getReelsById, type ReelView } from './reels';

export type FeedPage = { posts: PostView[]; next: FeedCursor | null };

/**
 * One page of a feed. "for-you" is every top-level post, ranked by engagement, freshness, distance and
 * who you follow (see for_you_items); "following" is people the viewer follows plus their own, newest
 * first. With `reels`, reels are among them, each shown as a post with a video (Mahdy, 2026-12-22).
 */
export async function getFeed(
  client: TypedClient,
  cursor: FeedCursor,
  viewerId: string | null,
  reels: boolean,
): Promise<FeedPage> {
  const size = LIMITS.feedPageSize;
  const offset = cursor.offset ?? 0;
  const following = cursor.feed === 'following';
  if (following && !viewerId) return { posts: [], next: null };
  const { data: order, error } = following
    ? await client.rpc('following_items', {
        p_before: cursor.before ?? undefined,
        p_before_id: cursor.beforeId ?? undefined,
        p_limit: size,
        p_reels: reels,
      })
    : await client.rpc('for_you_items', { p_offset: offset, p_limit: size, p_reels: reels });
  if (error) throw error;

  const found = await getPostsAndReels(client, order, viewerId);
  const page = order.flatMap(({ id }) => found.get(id) ?? []);
  if (order.length < size) return { posts: page, next: null };
  if (following) {
    const last = page.at(-1);
    return {
      posts: page,
      next: last ? { feed: 'following', before: last.createdAt, beforeId: last.id } : null,
    };
  }
  const end = offset + size;
  return {
    posts: page,
    next: end < 1000 ? { feed: 'for-you', before: null, beforeId: null, offset: end } : null,
  };
}

/** These posts and reels by their id, reels shown as posts. What the viewer may not see is left out (RLS). */
export async function getPostsAndReels(
  client: TypedClient,
  items: { kind: string; id: string }[],
  viewerId: string | null,
) {
  const ids = (kind: 'post' | 'reel') => items.flatMap((i) => (i.kind === kind ? [i.id] : []));
  const [posts, reels] = await Promise.all([
    getPostsById(client, ids('post'), viewerId),
    getReelsById(client, ids('reel'), viewerId),
  ]);
  return new Map([...posts, ...reels.map(asPost)].map((post) => [post.id, post]));
}

/** A reel as the feed shows it: a post with a video, its caption for words and its comments for replies. */
const asPost = (reel: ReelView): PostView => ({
  id: reel.id,
  body: reel.caption,
  photos: [],
  likeCount: reel.likeCount,
  replyCount: reel.commentCount,
  createdAt: reel.createdAt,
  replyToId: null,
  reelId: null,
  author: reel.author,
  event: null,
  liked: reel.liked,
  video: {
    videoPath: reel.videoPath,
    posterPath: reel.posterPath,
    width: reel.width,
    height: reel.height,
  },
});
