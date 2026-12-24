/**
 * `fetch` for the Supabase clients that act for the person visiting: when the connection drops before
 * the check of who is signed in is answered, it is asked once more. A member whose check was lost for a
 * moment got the signed-out screen. Only that check: the library tries reads of the database again by
 * itself, nothing that changes something is sent twice (the first may have gone through), and an answer
 * that did come, an error too, is passed on as it is.
 */
export const fetchAgain: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch (error) {
    const { url, method } =
      input instanceof Request ? input : { url: String(input), method: init?.method ?? 'GET' };
    if (!url.includes('/auth/v1/') || method !== 'GET' || init?.signal?.aborted) throw error;
    // With a signal: Next.js gives one page's identical requests a single result, the failed one here,
    // and leaves requests that carry a signal alone.
    return fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });
  }
};
