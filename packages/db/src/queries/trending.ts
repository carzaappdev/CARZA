import { pickTrending, trendingSince } from '@carza/shared';
import type { TypedClient } from '../index';
import { getTrendingPosts, type PostView } from './posts';
import { getTrendingReels, type ReelView } from './reels';

type Ranked = { authorId: string; likes: number; createdAt: string };
export type TrendingItem =
  ({ kind: 'post'; post: PostView } & Ranked) | ({ kind: 'reel'; reel: ReelView } & Ranked);

/**
 * Community's Trending carousel (Mahdy, 2026-12-21): posts and reels of the last 7 days, ranked
 * together by `pickTrending`. What a viewer may not see, RLS leaves out as everywhere.
 */
export async function getTrending(client: TypedClient): Promise<TrendingItem[]> {
  const since = trendingSince();
  const [posts, reels] = await Promise.all([
    getTrendingPosts(client, since),
    getTrendingReels(client, since),
  ]);
  return pickTrending<TrendingItem>([
    ...posts.map((post) => ({
      kind: 'post' as const,
      post,
      authorId: post.author.id,
      likes: post.likeCount,
      createdAt: post.createdAt,
    })),
    ...reels.map((reel) => ({
      kind: 'reel' as const,
      reel,
      authorId: reel.author.id,
      likes: reel.likeCount,
      createdAt: reel.createdAt,
    })),
  ]);
}
