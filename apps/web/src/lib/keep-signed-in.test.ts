import { describe, expect, it } from 'vitest';
import {
  BROWSER_OPEN_COOKIE,
  PENDING_COOKIE,
  UNTIL_CLOSE_COOKIE,
  readChoice,
  untilClose,
  verdict,
} from './keep-signed-in';

const jar = (cookies: Record<string, string>) => ({
  has: (name: string) => name in cookies,
  get: (name: string) => (name in cookies ? { value: cookies[name] ?? '' } : undefined),
});

const NOW = 1_800_000_000;
const DAY = 24 * 60 * 60;

describe('verdict', () => {
  it('leaves a session alone when the box was ticked', () => {
    expect(verdict(jar({}), 'sess-1', NOW)).toEqual({ kind: 'keep' });
    expect(verdict(jar({ 'sb-x-auth-token': 'x' }), 'sess-1', NOW)).toEqual({ kind: 'keep' });
  });

  it('ties a choice just made to the session it signed in, for 24 hours', () => {
    const cookies = { [PENDING_COOKIE]: '1', [BROWSER_OPEN_COOKIE]: '1' };
    expect(verdict(jar(cookies), 'sess-1', NOW)).toEqual({
      kind: 'bind',
      value: `sess-1.${NOW + DAY}`,
    });
  });

  it('keeps an unticked session while the browser is open and the day isn’t up', () => {
    const cookies = { [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW + 60}`, [BROWSER_OPEN_COOKIE]: '1' };
    expect(verdict(jar(cookies), 'sess-1', NOW)).toEqual({ kind: 'keep' });
  });

  it('ends it once the browser has been closed', () => {
    expect(verdict(jar({ [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW + 60}` }), 'sess-1', NOW)).toEqual({
      kind: 'end',
    });
    // Closed between choosing and signing in.
    expect(verdict(jar({ [PENDING_COOKIE]: '1' }), 'sess-1', NOW)).toEqual({ kind: 'end' });
  });

  it('ends it 24 hours after signing in, even with the browser open', () => {
    const cookies = { [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW}`, [BROWSER_OPEN_COOKIE]: '1' };
    expect(verdict(jar(cookies), 'sess-1', NOW)).toEqual({ kind: 'end' });
  });

  it('drops a choice left from another session instead of ending this one', () => {
    expect(verdict(jar({ [UNTIL_CLOSE_COOKIE]: `sess-0.${NOW + 60}` }), 'sess-1', NOW)).toEqual({
      kind: 'forget',
    });
    expect(verdict(jar({ [UNTIL_CLOSE_COOKIE]: 'planted' }), 'sess-1', NOW)).toEqual({
      kind: 'forget',
    });
  });

  it('without a session to go by, keeps one that is over from the page, and nothing else', () => {
    const kind = (cookies: Record<string, string>) => verdict(jar(cookies), undefined, NOW).kind;
    const open = { [BROWSER_OPEN_COOKIE]: '1' };
    // Closed since, closed between choosing and signing in, and 24 hours after signing in.
    expect(kind({ [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW + 60}` })).toBe('withhold');
    expect(kind({ [PENDING_COOKIE]: '1' })).toBe('withhold');
    expect(kind({ ...open, [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW}` })).toBe('withhold');

    expect(kind({})).toBe('keep');
    expect(kind({ ...open, [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW + 60}` })).toBe('keep');
    expect(kind({ ...open, [PENDING_COOKIE]: '1' })).toBe('keep');
    expect(kind({ [UNTIL_CLOSE_COOKIE]: 'planted' })).toBe('keep');
  });
});

describe('untilClose', () => {
  it('is true only for the session the choice was made for, or one being signed in', () => {
    expect(untilClose(jar({ [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW}` }), 'sess-1')).toBe(true);
    expect(untilClose(jar({ [UNTIL_CLOSE_COOKIE]: `sess-1.${NOW}` }), 'sess-2')).toBe(false);
    expect(untilClose(jar({ [PENDING_COOKIE]: '1' }), 'sess-2')).toBe(true);
    expect(untilClose(jar({}), 'sess-1')).toBe(false);
  });
});

describe('readChoice', () => {
  it('reads only well-formed values', () => {
    expect(readChoice(`sess-1.${NOW}`)).toEqual({ sessionId: 'sess-1', until: NOW });
    expect(readChoice('sess-1')).toBeNull();
    expect(readChoice('sess-1.soon')).toBeNull();
    expect(readChoice(`sess-1.${NOW}.x`)).toBeNull();
    expect(readChoice(undefined)).toBeNull();
  });
});
