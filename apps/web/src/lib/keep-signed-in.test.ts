import { describe, expect, it } from 'vitest';
import { BROWSER_OPEN_COOKIE, UNTIL_CLOSE_COOKIE, closedSinceSignIn } from './keep-signed-in';

const jar = (...names: string[]) => new Set(names);

describe('closedSinceSignIn', () => {
  it('keeps a member signed in who left "Keep me signed in" ticked', () => {
    expect(closedSinceSignIn(jar())).toBe(false);
    expect(closedSinceSignIn(jar('sb-x-auth-token'))).toBe(false);
  });

  it('keeps the session while the browser stays open', () => {
    expect(closedSinceSignIn(jar(UNTIL_CLOSE_COOKIE, BROWSER_OPEN_COOKIE))).toBe(false);
  });

  it('ends it once the browser has been closed (its session-only cookie is gone)', () => {
    expect(closedSinceSignIn(jar(UNTIL_CLOSE_COOKIE))).toBe(true);
  });
});
