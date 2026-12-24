import { SESSION_COOKIE_OPTIONS } from './supabase/cookie-options';

/**
 * "Keep me signed in" on the sign-in pages (Mahdy, 2026-12-21). Ticked, which is how it starts, a member
 * stays signed in as everyone always has. Unticked, the session ends once the browser (or the Carza app
 * on the home screen) has been closed, or 24 hours after signing in, whichever comes first.
 *
 * Three cookies carry it:
 * - PENDING, written in the browser just before signing in, says the box was unticked. It lasts ten
 *   minutes: long enough to come back from Google or Apple.
 * - BROWSER_OPEN, written with it, has no expiry, so the browser drops it when it closes.
 * - UNTIL_CLOSE ties the choice to the session that was then signed in: the proxy writes it (from the
 *   server, so Safari can't shorten its life) on that session's first request, holding the session's id
 *   and the time its 24 hours are up. A choice left over from any other session counts for nothing.
 */
export const PENDING_COOKIE = 'carza_keep_pending';
export const BROWSER_OPEN_COOKIE = 'carza_browser_open';
export const UNTIL_CLOSE_COOKIE = 'carza_until_close';

/** How long an unticked session lasts at most (Mahdy, 2026-12-21: "Also after 24 hours"). */
export const UNTIL_CLOSE_HOURS = 24;

// The longest the server keeps UNTIL_CLOSE: as long as the session's own cookies (400 days), so it is
// still there to end a session whose browser has stayed open.
export const UNTIL_CLOSE_MAX_AGE = 400 * 24 * 60 * 60;

type Jar = { has(name: string): boolean; get(name: string): { value: string } | undefined };

export type Verdict =
  { kind: 'keep' | 'forget' | 'end' | 'withhold' } | { kind: 'bind'; value: string };

/** The session id and deadline (epoch seconds) an UNTIL_CLOSE value holds, if it is one. */
export function readChoice(value: string | undefined) {
  const [sessionId, deadline, ...rest] = value?.split('.') ?? [];
  const until = Number(deadline);
  return sessionId && Number.isSafeInteger(until) && !rest.length ? { sessionId, until } : null;
}

/** True when this session was signed in with the box unticked. */
export function untilClose(jar: Jar, sessionId: string | undefined) {
  if (jar.has(PENDING_COOKIE)) return true;
  return (
    Boolean(sessionId) && readChoice(jar.get(UNTIL_CLOSE_COOKIE)?.value)?.sessionId === sessionId
  );
}

/**
 * What the proxy does for a request: tie a choice just made to this session (bind), drop one left over
 * from another session (forget), end the session (end), or nothing (keep). Without a session id, which
 * is also what a sign-in check that got no answer looks like, a session that is over can't be ended:
 * it is kept from the page (withhold). `now` in epoch seconds.
 */
export function verdict(jar: Jar, sessionId: string | undefined, now: number): Verdict {
  const closed = !jar.has(BROWSER_OPEN_COOKIE);
  const over: Verdict = { kind: sessionId ? 'end' : 'withhold' };
  if (jar.has(PENDING_COOKIE)) {
    if (closed) return over;
    return sessionId
      ? { kind: 'bind', value: `${sessionId}.${now + UNTIL_CLOSE_HOURS * 60 * 60}` }
      : { kind: 'keep' };
  }
  const value = jar.get(UNTIL_CLOSE_COOKIE)?.value;
  if (value === undefined) return { kind: 'keep' };
  const choice = readChoice(value);
  if (sessionId && choice?.sessionId !== sessionId) return { kind: 'forget' };
  return choice && (closed || now >= choice.until) ? over : { kind: 'keep' };
}

/**
 * Notes the choice in the browser, just before signing in (by password, Google or Apple). Ticked, or
 * after an attempt that failed, it leaves nothing behind.
 */
export function rememberChoice(keep: boolean) {
  const secure = SESSION_COOKIE_OPTIONS.secure ? '; secure' : '';
  const write = (name: string, value: string, maxAge?: number) => {
    const age = maxAge === undefined ? '' : `; max-age=${maxAge}`;
    document.cookie = `${name}=${value}; path=/${age}; samesite=lax${secure}`;
  };
  if (keep) {
    write(PENDING_COOKIE, '', 0);
    write(BROWSER_OPEN_COOKIE, '', 0);
  } else {
    write(PENDING_COOKIE, '1', 10 * 60);
    write(BROWSER_OPEN_COOKIE, '1');
  }
}
