import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_OPEN_COOKIE, UNTIL_CLOSE_COOKIE } from '@/lib/keep-signed-in';
import { updateSession } from './proxy';

vi.mock('server-only', () => ({}));
vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'a-publishable-key-for-tests',
    NEXT_PUBLIC_SITE_URL: 'https://carza.test',
  },
}));
vi.mock('@/env/server', () => ({ serverEnv: {} }));

const SESSION = 'sb-db-auth-token';
const VERIFIER = `${SESSION}-code-verifier`;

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
const cookieFor = (value: object) => `base64-${encode(value)}`;

/** The choice of an unticked box, tied to that session, with a minute of its 24 hours left. */
const choice = () => ({ [UNTIL_CLOSE_COOKIE]: `sess-1.${now() + 60}` });

/** Opens the feed with these cookies: which ones the page is given, and what the browser is told. */
async function open(cookies: Record<string, string>) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
  const response = await updateSession(
    new NextRequest('https://carza.test/?feed=for-you', { headers: { cookie } }),
  );
  const given = (response.headers.get('x-middleware-request-cookie') ?? '').split('; ');
  return { given: given.map((c) => c.split('=')[0]), told: response.headers.getSetCookie() };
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
  });

  it('leaves a kept session to the page’s own check', async () => {
    service(() => null);
    expect((await open({ [SESSION]: cookieFor(session()) })).given).toContain(SESSION);
  });

  it('leaves an unticked one too, while the browser is open and the day isn’t up', async () => {
    service(() => null);
    const cookies = {
      [SESSION]: cookieFor(session()),
      [BROWSER_OPEN_COOKIE]: '1',
      ...choice(),
    };
    expect((await open(cookies)).given).toContain(SESSION);
  });

  it.each([
    ['the browser was closed', choice()],
    ['its 24 hours are up', { [UNTIL_CLOSE_COOKIE]: 'sess-1.1', [BROWSER_OPEN_COOKIE]: '1' }],
  ])('keeps an unticked session from the page once %s', async (_, cookies) => {
    service(() => null);
    const { given, told } = await open({ [SESSION]: cookieFor(session()), ...cookies });
    expect(given).toEqual(Object.keys(cookies));
    // The browser still has it: the next check that is answered ends it, on the server too.
    expect(told).toEqual([]);
  });

  it('keeps every piece of a long session cookie from it', async () => {
    service(() => null);
    const value = cookieFor(session());
    const pieces = { [`${SESSION}.0`]: value.slice(0, 99), [`${SESSION}.1`]: value.slice(99) };
    expect((await open({ ...pieces, ...choice() })).given).toEqual([UNTIL_CLOSE_COOKIE]);
  });

  it('keeps one from it that was renewed on the way', async () => {
    service((url) => (url.includes('/token') ? Response.json(session()) : null));
    const { given, told } = await open({ [SESSION]: cookieFor(session(-60)), ...choice() });
    expect(given).toEqual([UNTIL_CLOSE_COOKIE]);
    // Next.js would hand the page any session the browser is told about.
    expect(told).toEqual([]);
  });

  it('still clears a session from the browser that the service says is gone', async () => {
    service(() => Response.json({ error_code: 'session_not_found' }, { status: 403 }));
    const { told } = await open({ [SESSION]: cookieFor(session()), ...choice() });
    expect(told).toEqual([expect.stringMatching(`^${SESSION}=; .*Max-Age=0`)]);
  });

  it('never touches a sign-in with Google or Apple that is on its way back', async () => {
    service(() => null);
    expect((await open({ [VERIFIER]: 'verifier', ...choice() })).given).toContain(VERIFIER);
  });
});
