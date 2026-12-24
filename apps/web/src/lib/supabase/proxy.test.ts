import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_OPEN_COOKIE, PENDING_COOKIE, UNTIL_CLOSE_COOKIE } from '@/lib/keep-signed-in';
import { updateSession } from './proxy';

vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'a-publishable-key-for-tests',
  },
}));
vi.mock('@/env/server', () => ({ serverEnv: {} }));

const SESSION = 'sb-db-auth-token';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

/** A member's session, called `sess-1`, whose token is good for another `seconds`. */
function session(seconds = 60 * 60) {
  const exp = now() + seconds;
  const token = { sub: 'member-1', session_id: 'sess-1', aud: 'authenticated', exp };
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(token)}.${encode({})}`,
    refresh_token: 'refresh-1',
    token_type: 'bearer',
    expires_in: seconds,
    expires_at: exp,
    user: { id: 'member-1' },
  };
}

/** The cookie that session is kept in. */
const signedIn = (seconds?: number) => ({ [SESSION]: `base64-${encode(session(seconds))}` });

/** The choice of an unticked box, tied to that session, with a minute of its 24 hours left. */
const choice = () => ({ [UNTIL_CLOSE_COOKIE]: `sess-1.${now() + 60}` });

/** Opens the feed with these cookies: which ones the page is given, and which the browser drops. */
async function open(cookies: Record<string, string>) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
  const response = await updateSession(
    new NextRequest('https://carza.test/?feed=for-you', { headers: { cookie } }),
  );
  const given = (response.headers.get('x-middleware-request-cookie') ?? '').split('; ');
  return {
    given: given.filter((c) => !c.endsWith('=')).map((c) => c.split('=')[0]),
    dropped: response.cookies.getAll().flatMap((c) => (c.value ? [] : [c.name])),
  };
}

/** Stands in for the sign-in service: `answer` by address, or a connection that drops. */
const service = (answer: (url: string) => Response | null) =>
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const response = answer(input instanceof Request ? input.url : String(input));
    return response ? Promise.resolve(response) : Promise.reject(new TypeError('fetch failed'));
  });

describe('a sign-in check that gets no answer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('leaves a kept session alone', async () => {
    service(() => null);
    expect(await open(signedIn())).toEqual({ given: [SESSION], dropped: [] });
  });

  it('leaves an unticked one alone too, while the browser is open and the day isn’t up', async () => {
    service(() => null);
    const cookies = { ...signedIn(), [BROWSER_OPEN_COOKIE]: '1', ...choice() };
    expect(await open(cookies)).toEqual({ given: Object.keys(cookies), dropped: [] });
  });

  it.each([
    ['the browser was closed', choice()],
    ['its 24 hours are up', { [UNTIL_CLOSE_COOKIE]: 'sess-1.1', [BROWSER_OPEN_COOKIE]: '1' }],
  ])('ends an unticked one all the same once %s', async (_, cookies) => {
    service(() => null);
    const { given, dropped } = await open({ ...signedIn(), ...cookies });
    expect(given).toEqual(Object.keys(cookies));
    expect(dropped).toEqual(expect.arrayContaining([SESSION, UNTIL_CLOSE_COOKIE]));
  });

  it('ends one that is kept in pieces', async () => {
    service(() => null);
    const value = signedIn()[SESSION];
    const pieces = { [`${SESSION}.0`]: value.slice(0, 99), [`${SESSION}.1`]: value.slice(99) };
    const { given, dropped } = await open({ ...pieces, ...choice() });
    expect(given).toEqual([UNTIL_CLOSE_COOKIE]);
    expect(dropped).toEqual(expect.arrayContaining(Object.keys(pieces)));
  });

  it('ends one that was renewed on the way', async () => {
    service((url) => (url.includes('/token') ? Response.json(session()) : null));
    const { given, dropped } = await open({ ...signedIn(-60), ...choice() });
    expect(given).toEqual([UNTIL_CLOSE_COOKIE]);
    expect(dropped).toContain(SESSION);
  });

  it('ends one that can’t be renewed', async () => {
    vi.useFakeTimers();
    service(() => null);
    const opened = open({ ...signedIn(-60), ...choice() });
    await vi.runAllTimersAsync();
    const { given, dropped } = await opened;
    expect(given).toEqual([UNTIL_CLOSE_COOKIE]);
    expect(dropped).toContain(SESSION);
  });

  it('leaves a choice just made for a check that is answered', async () => {
    service(() => null);
    const cookies = { ...signedIn(), [BROWSER_OPEN_COOKIE]: '1', [PENDING_COOKIE]: '1' };
    expect(await open(cookies)).toEqual({ given: Object.keys(cookies), dropped: [] });
  });

  it('ends nobody at another session’s choice', async () => {
    service(() => null);
    const { given, dropped } = await open({ ...signedIn(), [UNTIL_CLOSE_COOKIE]: 'sess-0.1' });
    expect(given).toContain(SESSION);
    expect(dropped).toEqual([UNTIL_CLOSE_COOKIE]);
  });

  it('finds the session beside what a sign-in with Google or Apple keeps', async () => {
    service(() => null);
    const cookies = { [`${SESSION}-code-verifier`]: 'verifier', ...signedIn(), ...choice() };
    expect((await open(cookies)).dropped).toContain(SESSION);
  });

  it('takes no harm from a cookie it can’t read', async () => {
    service(() => null);
    expect((await open({ [SESSION]: 'base64-nonsense', ...choice() })).given).toBeDefined();
  });
});

it('drops a session that the service says is gone', async () => {
  service(() => Response.json({ error_code: 'session_not_found' }, { status: 403 }));
  expect((await open(signedIn())).dropped).toEqual([SESSION]);
  vi.unstubAllGlobals();
});

describe('a signed-in-only page once the session is over', () => {
  const answer = (method: string, path: string) =>
    updateSession(new NextRequest(`https://carza.test${path}`, { method }));

  it('sends a visit to sign in, and lets a button through to its action', async () => {
    const visit = await answer('GET', '/account/settings');
    expect(visit.headers.get('location')).toBe(
      'https://carza.test/sign-in?next=%2Faccount%2Fsettings',
    );
    const button = await answer('POST', '/account/settings');
    expect(button.headers.get('location')).toBeNull();
    expect(button.headers.get('x-middleware-next')).toBe('1');
  });

  it('finishes a sign-in that came back to the home page, for both', async () => {
    for (const method of ['GET', 'POST'])
      expect((await answer(method, '/?code=abc')).headers.get('location')).toBe(
        'https://carza.test/auth/callback?code=abc',
      );
  });

  it('keeps a switched-off area shut for both', async () => {
    for (const method of ['GET', 'POST'])
      expect((await answer(method, '/dealer/d1')).headers.get('x-middleware-rewrite')).toBe(
        'https://carza.test/_hidden',
      );
  });
});
