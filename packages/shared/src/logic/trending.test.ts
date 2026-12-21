import { describe, expect, it } from 'vitest';
import { pickTrending, TRENDING, trendingSince } from './trending';

const item = (id: string, likes: number, createdAt: string) => ({ id, likes, createdAt });

describe('pickTrending', () => {
  it('puts the most liked first, and the newest first among equals', () => {
    const picked = pickTrending([
      item('a', 2, '2026-12-20T10:00:00Z'),
      item('b', 9, '2026-12-15T10:00:00Z'),
      item('c', 2, '2026-12-21T10:00:00Z'),
    ]);
    expect(picked.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });

  it(`stops at ${TRENDING.max}, or at the number asked for`, () => {
    const many = Array.from({ length: 30 }, (_, n) => item(String(n), n, '2026-12-20T10:00:00Z'));
    const picked = pickTrending(many);
    expect(picked).toHaveLength(TRENDING.max);
    expect(picked[0]?.id).toBe('29');
    expect(pickTrending(many, 3).map((i) => i.id)).toEqual(['29', '28', '27']);
  });

  it('leaves what it was given as it was', () => {
    const given = [item('a', 1, '2026-12-20T10:00:00Z'), item('b', 2, '2026-12-20T10:00:00Z')];
    pickTrending(given);
    expect(given.map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('trendingSince', () => {
  it(`opens the week ${TRENDING.days} days back`, () => {
    expect(trendingSince(Date.parse('2026-12-21T12:00:00Z'))).toBe('2026-12-14T12:00:00.000Z');
  });
});
