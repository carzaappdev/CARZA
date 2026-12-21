import { pickTrending, TRENDING, trendingSince, type Trends } from '@carza/shared';
import type { TypedClient } from '../index';
import { getTrendingPosts, type PostView } from './posts';
import { getTrendingReels, type ReelView } from './reels';

export type TrendingItem =
  ({ kind: 'post'; post: PostView } & Trends) | ({ kind: 'reel'; reel: ReelView } & Trends);

/**
 * Community's Trending carousel (Mahdy, 2026-12-21): the most liked posts and reels of the last 7
 * days, ranked together, and after them, where they can't fill the row, the most liked older ones.
 * What a viewer may not see, RLS leaves out as everywhere.
 */
export async function getTrending(client: TypedClient): Promise<TrendingItem[]> {
  const since = trendingSince();
  const week = await mostLiked(client, 'gte', since, TRENDING.max);
  if (week.length === TRENDING.max) return week;
  return [...week, ...(await mostLiked(client, 'lt', since, TRENDING.max - week.length))];
}

/** The `max` most liked posts and reels made since `since` ('gte') or before it ('lt'). */
async function mostLiked(client: TypedClient, made: 'gte' | 'lt', since: string, max: number) {
  const [posts, reels] = await Promise.all([
    getTrendingPosts(client, made, since, max),
    getTrendingReels(client, made, since, max),
  ]);
  return pickTrending<TrendingItem>(
    [
      ...posts.map((post) => ({
        kind: 'post' as const,
        post,
        likes: post.likeCount,
        createdAt: post.createdAt,
      })),
      ...reels.map((reel) => ({
        kind: 'reel' as const,
        reel,
        likes: reel.likeCount,
        createdAt: reel.createdAt,
      })),
    ],
    max,
  );
}
