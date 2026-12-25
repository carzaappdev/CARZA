/**
 * `fetch` for files, which passes them on without holding them in memory. On its own, Node keeps a copy of
 * all it sends, in case of a redirect, and Next one of every answer, for others who ask for the same: a
 * long video would be in memory whole, and several at once are more than there is room for.
 */
export const streamFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    cache: 'no-store',
    signal: init?.signal ?? AbortSignal.timeout(300_000), // Next copies nothing that has a signal,
    redirect: 'error', // and Node nothing that has these two.
    window: null,
  });
