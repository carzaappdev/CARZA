/**
 * Community's Trending carousel (Mahdy, 2026-12-21: "a carousel of the top 20 trending
 * posts/videos"; the same day: the most liked of the last 7 days, posts of words only too). Posts and
 * reels are ranked together: the most liked first, the newest first among equals, each liked at least
 * once (Mahdy, the same day: "Keep one like"), so a brand-new post can't land at the top of Community
 * on its own. Claude's reading, waiting for Mahdy's word: one per person, so a few accounts liking each
 * other can't fill it.
 */
export const TRENDING = {
  days: 7,
  max: 20,
  // Rows read at a time, of posts and of reels, and the most read of each.
  candidates: 60,
  scan: 600,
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

/**
 * Each person's best row: reads `page` (rows sorted best first) a page at a time until it has
 * `TRENDING.max` people or runs out, so a few people with many liked posts can't crowd everyone else
 * out of what is read.
 */
export async function bestPerPerson<T>(
  page: (from: number, to: number) => Promise<T[]>,
  personOf: (row: T) => string | undefined,
) {
  const best = new Map<string, T>();
  for (
    let from = 0;
    from < TRENDING.scan && best.size < TRENDING.max;
    from += TRENDING.candidates
  ) {
    const rows = await page(from, from + TRENDING.candidates - 1);
    for (const row of rows) {
      const person = personOf(row);
      if (person && !best.has(person) && best.size < TRENDING.max) best.set(person, row);
    }
    if (rows.length < TRENDING.candidates) break;
  }
  return [...best.values()];
}
