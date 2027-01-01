import { describe, expect, it, vi } from 'vitest';
import { allRows } from './all-rows';

describe('allRows', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  /** An API that hands over two rows at a time, whatever it is asked for. */
  const twoAtATime = (from: number) =>
    Promise.resolve({
      success: true as const,
      data: list.slice(from, from + 2),
      error: null,
      count: list.length,
      status: 206,
      statusText: 'Partial Content',
    });

  it('reads on until it has them all, and asks no more than that', async () => {
    const page = vi.fn(twoAtATime);
    expect(await allRows(page)).toEqual(list);
    expect(page.mock.calls.map(([from]) => from)).toEqual([0, 2, 4]);
  });

  it('refuses a list that wasn’t counted: it may be cut off', async () => {
    const page = async (from: number) => ({ ...(await twoAtATime(from)), count: null });
    await expect(allRows(page)).rejects.toThrow('count');
  });
});
