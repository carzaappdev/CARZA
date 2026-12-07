import { z } from 'zod';

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .default('')
    .transform((s) => s || undefined);

/** A dealership application. The ZIP code is looked up on the server to place the dealership. */
export const dealerApplicationSchema = z.object({
  name: z.string().trim().min(2, 'Enter your dealership’s name.').max(80),
  addressLine1: z.string().trim().min(3, 'Enter the street address.').max(120),
  addressLine2: optional(120),
  postalCode: z
    .string()
    .trim()
    .regex(/^[0-9]{5}$/, 'Enter a 5-digit ZIP code.'),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9()+\-. ]{7,20}$/, 'Enter a phone number buyers can call.'),
  email: optional(254).pipe(z.email('That email doesn’t look right.').optional()),
  website: optional(200).pipe(
    z
      .url('Enter the full address, starting with https://')
      .regex(/^https?:\/\//i, 'Enter the full address, starting with https://')
      .optional(),
  ),
  description: optional(600),
  /** The applicant's time zone as their device reports it (e.g. America/Chicago). */
  timezone: z
    .string()
    .trim()
    .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){1,2}$/)
    .catch('America/Chicago'),
});
export type DealerApplicationInput = z.input<typeof dealerApplicationSchema>;
