import type { PostgrestSingleResponse } from '@supabase/supabase-js';

/**
 * Every row of a list. The API hands over a limited number of rows at a time (the project's "max rows"
 * setting, 1,000 today) and says nothing when a list is longer, so this reads on until it has as many as
 * the API counts. `page` asks for the rows `from` to `to`, in an order that leaves no two rows tied, and
 * for the exact count: without it a cut-off list would look whole.
 */
export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<PostgrestSingleResponse<T[]>>,
) {
  const rows: T[] = [];
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + 999);
    if (error) throw error;
    if (count === null) throw new Error('The API didn’t count the rows.');
    rows.push(...data);
    if (!data.length || rows.length >= count) return rows;
  }
}
