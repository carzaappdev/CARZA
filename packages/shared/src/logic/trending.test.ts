import { describe, expect, it } from 'vitest';
import { bestPerPerson, pickTrending, TRENDING, trendingSince } from './trending';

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

describe('bestPerPerson', () => {
  // Rows sorted best first, as the database sends them, read a page at a time.
  const pager = (rows: { id: number; person: string }[]) => {
    const asked: number[] = [];
    const page = (from: number, to: number) => {
      asked.push(from);
      return Promise.resolve(rows.slice(from, to + 1));
    };
    return { page, asked };
  };

  it('keeps each person’s first row, and reads on past a page one person fills', async () => {
    const rows = [
      ...Array.from({ length: TRENDING.candidates + 5 }, (_, id) => ({ id, person: 'ana' })),
      { id: 900, person: 'ben' },
    ];
    const { page, asked } = pager(rows);
    const best = await bestPerPerson(page, (row) => row.person);
    expect(best.map((row) => row.id)).toEqual([0, 900]);
    expect(asked).toEqual([0, TRENDING.candidates]);
  });

  it(`stops once it has ${TRENDING.max} people`, async () => {
    const rows = Array.from({ length: 1_000 }, (_, id) => ({ id, person: `p${id}` }));
    const { page, asked } = pager(rows);
    expect(await bestPerPerson(page, (row) => row.person)).toHaveLength(TRENDING.max);
    expect(asked).toEqual([0]);
  });

  it(`reads ${TRENDING.scan} rows at most`, async () => {
    const rows = Array.from({ length: 5_000 }, (_, id) => ({ id, person: 'ana' }));
    const { page, asked } = pager(rows);
    await bestPerPerson(page, (row) => row.person);
    expect(asked.at(-1)).toBe(TRENDING.scan - TRENDING.candidates);
  });
});
