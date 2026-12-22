import { describe, expect, it } from 'vitest';
import { waitlistSchema } from './waitlist';

describe('waitlistSchema', () => {
  it('trims and lowercases the email and drops an empty first name', () => {
    expect(waitlistSchema.parse({ email: '  Mahdy@Example.COM ', firstName: '  ' })).toEqual({
      email: 'mahdy@example.com',
      firstName: undefined,
    });
  });

  it('keeps a trimmed first name', () => {
    expect(waitlistSchema.parse({ email: 'a@b.co', firstName: ' Sam ' }).firstName).toBe('Sam');
  });

  it.each(['', '   ', 'not-an-email', 'a@b', 'a b@c.com', `${'x'.repeat(250)}@b.com`])(
    'rejects %j',
    (email) => {
      expect(waitlistSchema.safeParse({ email }).success).toBe(false);
    },
  );

  it('says what is wrong with an empty email', () => {
    const r = waitlistSchema.safeParse({ email: ' ' });
    expect(r.success ? '' : r.error.issues[0]?.message).toBe('Enter your email address.');
  });

  it('rejects a first name that is too long', () => {
    expect(waitlistSchema.safeParse({ email: 'a@b.co', firstName: 'x'.repeat(61) }).success).toBe(
      false,
    );
  });
});
