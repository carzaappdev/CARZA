import { afterEach, describe, expect, it, vi } from 'vitest';
import { handOffEmail, takeEmail } from './email-handoff';

describe('an email typed on the welcome screen, on its way to the page it opens', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is given once, to the page it was meant for', () => {
    handOffEmail('team@shop.test', '/parts-shop/login');
    expect(takeEmail('/parts-shop/login')).toBe('team@shop.test');
    expect(takeEmail('/parts-shop/login')).toBeNull();
  });

  it('never fills in another page, and is let go there', () => {
    handOffEmail('driver@example.test', '/sign-up');
    expect(takeEmail('/dealer/login')).toBeNull();
    expect(takeEmail('/sign-up')).toBeNull();
  });

  it('is let go after a minute', () => {
    vi.useFakeTimers();
    handOffEmail('team@shop.test', '/dealer/login');
    vi.advanceTimersByTime(60_000);
    expect(takeEmail('/dealer/login')).toBeNull();
  });
});
