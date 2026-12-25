import { z } from 'zod';
import { emailSchema } from './auth';
import { mustTick } from './dealer';

/** How long Carza has to take an intimate image down once it has been asked to. */
export const REMOVAL_HOURS = 48;

const words = (max: number) => z.string().trim().max(max, 'That’s too long.');

/** Asking Carza to take down an intimate image (/image-removal). Nobody needs an account for it. */
export const removalRequestSchema = z.object({
  /** Whose image it is. */
  who: z.enum(['me', 'someone-else'], { error: 'Choose who is shown.' }),
  minor: z.literal('on').optional(),
  location: words(2000).min(1, 'Tell us where it is: a link, or whose post or profile it’s on.'),
  details: words(2000).default(''),
  name: words(120).min(1, 'Enter your full name.'),
  email: emailSchema,
  noConsent: mustTick('Confirm this to send your request.'),
});

/** What a request is called in emails about it: the start of its id. */
export const removalReference = (id: string) => id.slice(0, 8).toUpperCase();

/**
 * An admin closes a request. When nothing was taken down, the record says why. `minor` is the admin's
 * word that the person shown looks under 18.
 */
export const closeRemovalSchema = z
  .object({ requestId: z.guid(), takenDown: z.boolean(), minor: z.boolean(), note: words(1000) })
  .refine((v) => v.takenDown || v.note, {
    path: ['note'],
    message: 'Say why nothing was removed.',
  });

/** The address of something on Carza that a request is about, to see what taking it down takes. */
export const imageAddressSchema = words(2000);
export const takeDownSchema = z.object({
  requestId: z.guid(),
  addresses: z.array(imageAddressSchema).min(1).max(200),
});
