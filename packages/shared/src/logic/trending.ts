/**
 * Community's Trending carousel (Mahdy, 2026-12-21: "a carousel of the top 20 trending
 * posts/videos"; the same day: the most liked of the last 7 days, text-only posts too). Posts and
 * reels are ranked together: the most liked first, the newest first among equals, and one per
 * person (Claude's reading, so a few accounts liking each other can't fill it).
 */
export const TRENDING = {
  days: 7,
  max: 20,
  // How many posts, and how many reels, are read to pick from: enough for 20 different people.
  candidates: 60,
} as const;

/** Where the Trending window opens, as a timestamp the database compares. */
export function trendingSince(now = Date.now()) {
  return new Date(now - TRENDING.days * 86_400_000).toISOString();
}

export type Trends = { authorId: string; likes: number; createdAt: string };

/** The top of `items`: the most liked first, the newest among equals, one per person. */
export function pickTrending<T extends Trends>(items: readonly T[], max: number = TRENDING.max) {
  const authors = new Set<string>();
  return [...items]
    .sort((a, b) => b.likes - a.likes || Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .filter((item) => !authors.has(item.authorId) && authors.add(item.authorId))
    .slice(0, max);
}
