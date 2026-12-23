/**
 * Community's Trending carousel (Mahdy, 2026-12-21: "a carousel of the top 20 trending
 * posts/videos"; the same day: the most liked of the last 7 days). It has posts with a photo and
 * videos, never a post of words only (Mahdy, 2026-12-23: "The trending carousel should only be photo
 * and video posts"). The two are ranked together: the most liked first, the newest first among
 * equals, each liked at least once (Mahdy, 2026-12-21: "Keep one like"), so a post nobody has liked
 * can't land at the top of Community. Where the last 7 days can't fill the row, the most liked older
 * ones follow them, and one person can have any number of cards (Mahdy, the same day, once the live
 * row had shown a single card: "Add older liked posts" and "No limit per person"). A member's like on
 * their own post or reel isn't counted here (Mahdy, the same day: "Don't count a member's own like"),
 * so nobody fills the row by liking their own posts: `likes` is the database's `others_like_count`.
 */
export const TRENDING = { days: 7, max: 20 } as const;

/** Where the Trending week opens, as a timestamp the database compares. */
export function trendingSince(now = Date.now()) {
  return new Date(now - TRENDING.days * 86_400_000).toISOString();
}

export type Trends = { likes: number; createdAt: string };

/** A row's worth of `items`: the most liked first, the newest among equals. */
export function pickTrending<T extends Trends>(items: readonly T[]) {
  return [...items]
    .sort((a, b) => b.likes - a.likes || Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, TRENDING.max);
}
