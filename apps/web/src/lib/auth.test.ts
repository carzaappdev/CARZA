import { afterEach, describe, expect, it, vi } from 'vitest';
import { endSession } from './auth';
import { BROWSER_OPEN_COOKIE, UNTIL_CLOSE_COOKIE } from './keep-signed-in';
import { ZIP_COOKIE } from './search';

/** The browser's cookies, as a Server Action reads and sets them. */
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name)),
      delete: (name: string) => jar.delete(name),
    }),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'a-publishable-key-for-tests',
  },
}));

const SESSION = 'sb-db-auth-token';

/** Signs this browser in, with a token that is good for another `seconds`. */
function signIn(seconds: number) {
  const session = {
    access_token: 'token-1',
    refresh_token: 'refresh-1',
    expires_at: Math.floor(Date.now() / 1000) + seconds,
    user: { id: 'member-1' },
  };
  jar.set(SESSION, `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`);
}

describe('endSession', () => {
  afterEach(() => {
    jar.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('signs out, and the device forgets the choice and the ZIP code made on it', async () => {
    const service = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', service);
    signIn(60 * 60);
    for (const name of [UNTIL_CLOSE_COOKIE, BROWSER_OPEN_COOKIE, ZIP_COOKIE, 'theme'])
      jar.set(name, 'x');

    expect(await endSession('global')).toBe(true);
    expect(service).toHaveBeenCalledExactlyOnceWith(
      'https://db.test/auth/v1/logout?scope=global',
      expect.anything(),
    );
    expect([...jar.keys()]).toEqual(['theme']);
  });

  it.each([
    ['a session', 60 * 60],
    ['a session that has to be renewed first', -60],
  ])('ends %s on this device when Supabase can’t be reached, and says so', async (_, seconds) => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    signIn(seconds);
    const ended = endSession('global');
    await vi.runAllTimersAsync();
    expect(await ended).toBe(false);
    expect(jar.size).toBe(0);
  });
});
