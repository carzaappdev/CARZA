import { describe, expect, it } from 'vitest';
import { pickTrending, TRENDING, trendingSince } from './trending';

const item = (id: string, authorId: string, likes: number, createdAt: string) => ({
  id,
  authorId,
  likes,
  createdAt,
});

describe('pickTrending', () => {
  it('puts the most liked first, and the newest first among equals', () => {
    const picked = pickTrending([
      item('a', 'ana', 2, '2026-12-20T10:00:00Z'),
      item('b', 'ben', 9, '2026-12-15T10:00:00Z'),
      item('c', 'cal', 2, '2026-12-21T10:00:00Z'),
    ]);
    expect(picked.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });

  it('keeps one per person, their most liked', () => {
    const picked = pickTrending([
      item('post', 'ana', 3, '2026-12-20T10:00:00Z'),
      item('reel', 'ana', 7, '2026-12-19T10:00:00Z'),
      item('other', 'ben', 5, '2026-12-20T10:00:00Z'),
    ]);
    expect(picked.map((i) => i.id)).toEqual(['reel', 'other']);
  });

  it(`stops at ${TRENDING.max}`, () => {
    const many = Array.from({ length: 30 }, (_, n) =>
      item(String(n), `person-${n}`, n, '2026-12-20T10:00:00Z'),
    );
    const picked = pickTrending(many);
    expect(picked).toHaveLength(TRENDING.max);
    expect(picked[0]?.id).toBe('29');
  });

  it('leaves what it was given as it was', () => {
    const given = [
      item('a', 'ana', 1, '2026-12-20T10:00:00Z'),
      item('b', 'ben', 2, '2026-12-20T10:00:00Z'),
    ];
    pickTrending(given);
    expect(given.map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('trendingSince', () => {
  it(`opens the window ${TRENDING.days} days back`, () => {
    expect(trendingSince(Date.parse('2026-12-21T12:00:00Z'))).toBe('2026-12-14T12:00:00.000Z');
  });
});
