import { describe, expect, it } from 'vitest';
import { dealerApplicationSchema } from './dealer';

const base = {
  name: 'Lakeside Motors',
  addressLine1: '100 Lake St',
  postalCode: '78701',
  phone: '(512) 555-0100',
};

describe('dealerApplicationSchema', () => {
  it('accepts the required details and treats blank optional fields as not given', () => {
    const parsed = dealerApplicationSchema.parse({
      ...base,
      email: '',
      website: ' ',
      timezone: 'America/Chicago',
    });
    expect(parsed.email).toBeUndefined();
    expect(parsed.website).toBeUndefined();
    expect(parsed.timezone).toBe('America/Chicago');
  });
  it('rejects a bad ZIP, phone, email or website', () => {
    for (const bad of [
      { postalCode: '7870' },
      { phone: 'call me' },
      { email: 'nope' },
      { website: 'lakeside.com' },
    ]) {
      expect(
        dealerApplicationSchema.safeParse({ ...base, ...bad }).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });
  it('falls back to a default time zone when the device sends something odd', () => {
    expect(dealerApplicationSchema.parse({ ...base, timezone: '<script>' }).timezone).toBe(
      'America/Chicago',
    );
  });
});
