import { z } from 'zod';
import { dealerListingSchema } from './dealer-listing';

/**
 * A member's own car for sale (Mahdy, 2026-12-14). The same details as a dealer's car, without the
 * stock number and the condition (a member's car is a used car), plus where the car is and, if the
 * seller wants, a phone number. Only the ZIP code's city and a point near it are ever shown; the
 * phone number is shown to signed-in members while the car is on sale.
 */
export const privateListingSchema = dealerListingSchema
  .omit({ stockNumber: true, condition: true })
  .extend({
    postalCode: z
      .string()
      .trim()
      .regex(/^[0-9]{5}$/, 'Enter a 5-digit ZIP code.'),
    phone: z
      .string()
      .trim()
      .default('')
      // Digits and the usual punctuation, with at least seven digits among them.
      .refine(
        (v) => v === '' || (/^[0-9()+\-. ]{7,20}$/.test(v) && v.replace(/\D/g, '').length >= 7),
        'Enter a phone number, or leave it blank.',
      )
      .transform((v) => v || undefined),
  });
export type PrivateListing = z.infer<typeof privateListingSchema>;

export const updatePrivateListingSchema = privateListingSchema.extend({ listingId: z.guid() });

/** What a member can do to their own listing's state. */
export const PRIVATE_LISTING_ACTIONS = ['publish', 'pause', 'resume', 'sold', 'remove'] as const;
export type PrivateListingAction = (typeof PRIVATE_LISTING_ACTIONS)[number];
export const privateListingStateSchema = z.object({
  listingId: z.guid(),
  action: z.enum(PRIVATE_LISTING_ACTIONS),
});
