import { CONTACT_EMAIL } from '../constants/contact';

/**
 * Maps Supabase Auth error codes to safe, friendly copy. Unknown codes get a generic message:
 * we never show raw provider/server error text to users.
 */
const MESSAGES = new Map<string, string>(
  Object.entries({
    invalid_credentials: 'That email and password don’t match.',
    email_not_confirmed: 'Confirm your email first. Check your inbox for the link.',
    user_banned: `This account is suspended. If you think that’s a mistake, write to ${CONTACT_EMAIL}.`,
    user_already_exists: 'An account with this email already exists. Try signing in.',
    // Also returned when leaked-password protection finds the password in a known breach.
    weak_password:
      'That password is too easy to guess or has appeared in a data breach. Choose a different one.',
    same_password: 'Your new password must be different from the old one.',
    over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
    over_email_send_rate_limit: 'Too many emails sent. Wait a few minutes and try again.',
    // The bot check (Cloudflare Turnstile): no pass came with the request, or it wasn't good.
    captcha_failed:
      'We couldn’t check that you’re not a robot. Please try again. If it keeps happening, turn off your ad blocker for Carza or use another browser.',
    reauthentication_needed: 'For your security, sign in again before changing your password.',
    otp_expired: 'That link has expired or was already used. Request a new one.',
    flow_state_expired: 'That sign-in took too long. Please try again.',
    session_not_found: 'Your session expired. Please sign in again.',
    oauth_failed: 'We couldn’t sign you in with that provider. Please try again.',
    email_address_invalid: 'That email address can’t receive mail. Check it and try again.',
    signup_disabled: 'New sign-ups are paused right now. Please try again later.',
    provider_disabled: 'That sign-in option isn’t available yet. Use email instead.',
    email_confirmed: 'Your email is confirmed. Sign in to finish setting up your account.',
    link_invalid: 'That link is invalid or has expired. Request a new one.',
    sign_out_failed: 'We couldn’t finish signing out your other devices. Sign in and try again.',
  }),
);

export const GENERIC_AUTH_ERROR = 'Something went wrong. Please try again.';

export function authErrorMessage(code: string | null | undefined): string {
  return (code && MESSAGES.get(code)) || GENERIC_AUTH_ERROR;
}

/**
 * Whether a form that emails a link shows this error: too many requests, or no bot check. Any other
 * gets the same answer as success, so that the form doesn't tell who has an account.
 */
export function showsOnEmailForm(code: string | null | undefined): boolean {
  return code === 'captcha_failed' || Boolean(code?.startsWith('over_'));
}

/**
 * Whether a sign-up was for an email that already has an account. Supabase makes no second account
 * and sends no email. It answers in one of two ways: with a stand-in user that has no sign-in
 * methods (the hosted project, where email and phone confirmation are both on), or with
 * `user_already_exists` (where either is off, as on the local stack). An account still waiting for
 * its email to be confirmed is neither: it is sent its link again.
 */
export function alreadyHasAccount(
  user: { identities?: unknown[] } | null,
  errorCode: string | null | undefined,
): boolean {
  return errorCode === 'user_already_exists' || user?.identities?.length === 0;
}

/** Codes our own routes put in `?error=` (allow-listed so the URL can't inject arbitrary text). */
export const AUTH_ERROR_CODES = [...MESSAGES.keys()];
