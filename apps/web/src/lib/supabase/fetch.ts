/**
 * `fetch` for the Supabase clients that act for the person visiting: a read whose connection drops
 * before an answer comes is asked once more. The library tries reads of the database again by itself,
 * but not the check of who is signed in, and a member whose check was lost for a moment got the
 * signed-out screen. Nothing that changes something is sent twice (the first may have gone through),
 * and an answer that did come, an error too, is passed on as it is.
 */
export const fetchAgain: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch (error) {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (!['GET', 'HEAD'].includes(method) || init?.signal?.aborted) throw error;
    // With a signal: Next.js gives one page's identical requests a single result, the failed one here,
    // and leaves requests that carry a signal alone.
    return fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });
  }
};
