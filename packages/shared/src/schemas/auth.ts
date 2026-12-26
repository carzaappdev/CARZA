import { z } from 'zod';

// Mirrors the Supabase Auth password policy (supabase/config.toml + dashboard):
// at least 10 characters, with letters and digits.
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  // bcrypt (Supabase Auth) only uses the first 72 BYTES; reject longer so no part is silently ignored.
  .refine((v) => new TextEncoder().encode(v).length <= 72, 'That password is too long.')
  .regex(/[A-Za-z]/, 'Include at least one letter.')
  .regex(/[0-9]/, 'Include at least one number.');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254));

/**
 * An @username, without the "@": 3 to 30 lowercase letters, numbers and underscores. The same rule as
 * the database's. One per account, and no two accounts share one (the database's rule too).
 */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  // People type the "@" they see everywhere else. It isn't part of the name.
  .transform((v) => v.replace(/^@/, ''))
  .pipe(
    z.string().regex(/^[a-z0-9_]{3,30}$/, '3–30 characters: letters, numbers and underscores.'),
  );

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.'),
});

export const signUpSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter your name.').max(60, 'Use at most 60 characters.'),
  /** Chosen when joining (Mahdy, 2026-12-12). */
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  /** The 18+ and Terms checkbox. Unchecked boxes aren't sent at all, so this must be exactly 'on'. */
  agree: z.literal('on', {
    error: 'Confirm you’re 18 or older and agree to the Terms to continue.',
  }),
});

/** Choosing a username on its own: first-run setup, for people who joined without one of their own. */
export const chooseUsernameSchema = z.object({ username: usernameSchema });

/** What a new member says brings them to Carza (first-run setup). Stored with the account. */
export const INTERESTS = ['cars', 'culture', 'community'] as const;
export type Interest = (typeof INTERESTS)[number];
export const interestsSchema = z.array(z.enum(INTERESTS)).min(1).max(INTERESTS.length);

export const resetPasswordSchema = z.object({ email: emailSchema });

export const updatePasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords don't match.",
    path: ['confirmPassword'],
  });

/** OTP types accepted by /auth/confirm (links from Supabase auth emails). */
export const emailOtpTypeSchema = z.enum([
  'signup',
  'email',
  'recovery',
  'email_change',
  'invite',
  'magiclink',
]);

/** First error message per field, for showing next to inputs. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    out[key] ??= issue.message;
  }
  return out;
}
