import { afterEach, describe, expect, it, vi } from 'vitest';
import { handOffBusinessEmail, takeBusinessEmail } from './business-email-handoff';

describe('the Business login email, on its way to the login page', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is given once, to the first page that takes it', () => {
    handOffBusinessEmail('team@shop.test');
    expect(takeBusinessEmail()).toBe('team@shop.test');
    expect(takeBusinessEmail()).toBeNull();
  });

  it('is let go after a minute', () => {
    vi.useFakeTimers();
    handOffBusinessEmail('team@shop.test');
    vi.advanceTimersByTime(60_000);
    expect(takeBusinessEmail()).toBeNull();
  });
});
