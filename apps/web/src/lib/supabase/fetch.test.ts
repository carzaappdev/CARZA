import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAgain } from './fetch';

const dropped = () => new TypeError('fetch failed', { cause: new Error('other side closed') });

/** Stands in for the network: each request takes the next answer, an Error being a lost connection. */
function network(...answers: (Response | Error)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(() => {
    const answer = answers.shift() ?? new Error('one request too many');
    return answer instanceof Response ? Promise.resolve(answer) : Promise.reject(answer);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('a check of who is signed in whose connection drops', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is asked once more', async () => {
    const fetch = network(dropped(), new Response('here'));
    const answer = await fetchAgain('https://db.test/auth/v1/user', { method: 'GET' });
    expect(await answer.text()).toBe('here');
    expect(fetch).toHaveBeenCalledTimes(2);
    // Next.js hands one page's identical requests the same result, a failed one too, unless they carry
    // a signal.
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeUndefined();
    expect(fetch.mock.calls[1]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('is given up on after the second time', async () => {
    const fetch = network(dropped(), dropped());
    await expect(fetchAgain('https://db.test/auth/v1/user')).rejects.toThrow('fetch failed');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('is not repeated once it was called off', async () => {
    const fetch = network(dropped());
    const signal = AbortSignal.abort();
    const check = fetchAgain('https://db.test/auth/v1/user', { signal });
    await expect(check).rejects.toThrow('fetch failed');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('anything else whose connection drops', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is never repeated: what changes something, and a read of the database', async () => {
    const requests = [
      ...['POST', 'PUT', 'PATCH', 'DELETE'].map((method) => ['/auth/v1/user', method] as const),
      ['/rest/v1/posts', 'GET'], // the library asks for these again by itself
    ] as const;
    for (const [path, method] of requests) {
      const fetch = network(dropped(), dropped());
      const url = `https://db.test${path}`;
      await expect(fetchAgain(url, { method })).rejects.toThrow('fetch failed');
      expect(fetch).toHaveBeenCalledTimes(1);
      await expect(fetchAgain(new Request(url, { method }))).rejects.toThrow('fetch failed');
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  });
});

describe('an answer that came', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is passed on as it is, an error too', async () => {
    const fetch = network(new Response('no', { status: 503 }));
    expect((await fetchAgain('https://db.test/auth/v1/user')).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('who is signed in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const check = async (options: { fetch?: typeof fetch }) => {
    network(dropped(), Response.json({ id: 'a-member', aud: 'authenticated' }));
    const client = createClient('https://db.test', 'a-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: options,
    });
    return (await client.auth.getUser('their-token')).data.user?.id;
  };

  it('is still known after a dropped connection, which the library alone does not manage', async () => {
    expect(await check({})).toBeUndefined();
    expect(await check({ fetch: fetchAgain })).toBe('a-member');
  });
});
