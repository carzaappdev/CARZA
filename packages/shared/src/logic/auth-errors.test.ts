import { describe, expect, it } from 'vitest';
import {
  alreadyHasAccount,
  authErrorMessage,
  GENERIC_AUTH_ERROR,
  showsOnEmailForm,
} from './auth-errors';

describe('authErrorMessage', () => {
  it('maps known codes', () => {
    expect(authErrorMessage('invalid_credentials')).toMatch(/don’t match/);
    expect(authErrorMessage('user_banned')).toMatch(/^This account is suspended\. .*@/);
  });
  it('never echoes unknown input', () => {
    expect(authErrorMessage('<script>alert(1)</script>')).toBe(GENERIC_AUTH_ERROR);
    expect(authErrorMessage(undefined)).toBe(GENERIC_AUTH_ERROR);
    expect(authErrorMessage('toString')).toBe(GENERIC_AUTH_ERROR);
  });
});

describe('showsOnEmailForm', () => {
  it('says what stopped the request itself, and nothing that depends on the account', () => {
    expect(showsOnEmailForm('captcha_failed')).toBe(true);
    expect(showsOnEmailForm('over_email_send_rate_limit')).toBe(true);
    expect(showsOnEmailForm('user_not_found')).toBe(false);
    expect(showsOnEmailForm(undefined)).toBe(false);
  });
});

describe('alreadyHasAccount', () => {
  it('knows the stand-in user Supabase answers with when the email is taken', () => {
    expect(alreadyHasAccount({ identities: [] }, undefined)).toBe(true);
  });
  it('knows the error Supabase answers with where a confirmation is switched off', () => {
    expect(alreadyHasAccount(null, 'user_already_exists')).toBe(true);
  });
  it('lets through a new account, and one that has not confirmed its email yet', () => {
    expect(alreadyHasAccount({ identities: [{ provider: 'email' }] }, undefined)).toBe(false);
    expect(alreadyHasAccount({}, undefined)).toBe(false);
    expect(alreadyHasAccount(null, 'over_email_send_rate_limit')).toBe(false);
    expect(alreadyHasAccount(null, null)).toBe(false);
  });
});
