import { z } from 'zod';

/** Trimmed and lowercased, the same way the database stores it, so repeats match. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** The Coming Soon waitlist form. Shared by the browser (instant feedback) and the server (the real check). */
export const waitlistSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .max(254, 'That email address is too long.')
    .pipe(z.email('Enter a valid email address.'))
    .transform(normalizeEmail),
  firstName: z
    .string()
    .trim()
    .max(60, 'Keep your first name under 60 characters.')
    .regex(/^[^\p{Cc}]*$/u, 'Remove any special characters.')
    .optional()
    .transform((v) => v || undefined),
});
export type WaitlistInput = z.input<typeof waitlistSchema>;

/**
 * What the server says after a signup it saved, or found already saved. `emailed` is true only when the
 * confirmation email for a new signup was accepted for delivery; `play` when this browser got a Coastal
 * Drive play pass.
 */
export type WaitlistResult = { status: 'joined' | 'exists'; emailed: boolean; play: boolean };
