import { describe, expect, it } from 'vitest';
import {
  fieldErrors,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
  usernameSchema,
} from './auth';

describe('auth schemas', () => {
  it('normalizes email', () => {
    const r = signInSchema.parse({ email: '  Me@Example.COM ', password: 'x' });
    expect(r.email).toBe('me@example.com');
  });

  it('enforces the password policy on sign-up', () => {
    const bad = signUpSchema.safeParse({ displayName: 'A', email: 'a@b.co', password: 'short1' });
    expect(bad.success).toBe(false);
    const noDigit = signUpSchema.safeParse({
      displayName: 'A',
      email: 'a@b.co',
      password: 'longenoughpassword',
    });
    expect(noDigit.success).toBe(false);
    const ok = signUpSchema.safeParse({
      displayName: ' Ana ',
      username: 'ana_drives',
      email: 'a@b.co',
      password: 'longenough1',
      agree: 'on',
    });
    expect(ok.success && ok.data.displayName).toBe('Ana');
  });

  it('asks for a username on sign-up, and tidies what people type', () => {
    const join = (username?: string) =>
      signUpSchema.safeParse({
        displayName: 'Ana',
        username,
        email: 'a@b.co',
        password: 'longenough1',
        agree: 'on',
      });
    // Typed the way it is shown: with the "@", capitals and a stray space.
    const typed = join(' @Ana_Drives ');
    expect(typed.success && typed.data.username).toBe('ana_drives');

    for (const bad of [
      undefined,
      '',
      'ab',
      'a'.repeat(31),
      'ana drives',
      'ana-drives',
      'ana.d',
      'añá',
      '@@ana',
    ])
      expect(join(bad).success, String(bad)).toBe(false);
    const short = join('ab');
    expect(short.success ? null : fieldErrors(short.error).username).toBe(
      '3–30 characters: letters, numbers and underscores.',
    );
  });

  it('takes the shortest and the longest username the database does', () => {
    expect(usernameSchema.parse('abc')).toBe('abc');
    expect(usernameSchema.parse('a'.repeat(30))).toBe('a'.repeat(30));
    expect(usernameSchema.parse('r32_gtr')).toBe('r32_gtr');
  });

  it('requires the 18+ and Terms checkbox on sign-up', () => {
    const r = signUpSchema.safeParse({
      displayName: 'Ana',
      username: 'ana_drives',
      email: 'a@b.co',
      password: 'longenough1',
    });
    expect(r.success).toBe(false);
    expect(r.success ? null : fieldErrors(r.error).agree).toMatch(/18 or older/);
  });

  it('requires matching passwords and reports the field', () => {
    const r = updatePasswordSchema.safeParse({
      password: 'longenough1',
      confirmPassword: 'longenough2',
    });
    expect(r.success).toBe(false);
    if (!r.success)
      expect(fieldErrors(r.error)).toEqual({ confirmPassword: "Passwords don't match." });
  });
});
