import { z } from 'zod';
import { DEALER_ROLES } from '../constants/enums';
import { emailSchema } from './auth';
import { dealerApplicationSchema } from './dealer';

/** Inviting someone to the team. Ownership is never given by invitation. */
export const inviteMemberSchema = z.object({
  dealershipId: z.guid(),
  email: emailSchema,
  role: z.enum(['staff', 'admin'], 'Choose a role.'),
});

export const memberRoleSchema = z.object({
  dealershipId: z.guid(),
  userId: z.guid(),
  role: z.enum(DEALER_ROLES),
});

export const removeMemberSchema = z.object({ dealershipId: z.guid(), userId: z.guid() });

export const revokeInvitationSchema = z.object({ invitationId: z.guid() });

/** The secret in an invitation link: 32 random bytes, as hex. */
export const invitationTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const OPENING_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type OpeningDay = (typeof OPENING_DAYS)[number];

const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Choose a time.');

/** One day: closed (null), or an opening time and a later closing time, as "HH:MM". */
const dayHours = z
  .object({ open: clock, close: clock })
  .refine((v) => v.open < v.close, {
    message: 'The closing time must be after the opening time.',
    path: ['close'],
  })
  .nullable();

/** A week of opening hours, in the dealership's own time zone. Every day is stated. */
export const openingHoursSchema = z.object({
  mon: dayHours,
  tue: dayHours,
  wed: dayHours,
  thu: dayHours,
  fri: dayHours,
  sat: dayHours,
  sun: dayHours,
});
export type OpeningHours = z.infer<typeof openingHoursSchema>;

/**
 * What an approved dealership's owner or admins can change about it: how to reach it, where it is,
 * what it says about itself and when it is open. Not its name (that is what Carza approved).
 */
export const dealershipDetailsSchema = dealerApplicationSchema
  .pick({
    phone: true,
    email: true,
    website: true,
    addressLine1: true,
    addressLine2: true,
    postalCode: true,
  })
  .extend({
    dealershipId: z.guid(),
    description: z
      .string()
      .trim()
      .max(2000, 'Use at most 2,000 characters.')
      .default('')
      .transform((s) => s || undefined),
    /** Null when no day is open: the page then shows no hours at all. */
    hours: openingHoursSchema.nullable(),
  });
export type DealershipDetails = z.infer<typeof dealershipDetailsSchema>;

export const DEALERSHIP_IMAGE_KINDS = ['logo', 'cover'] as const;
export type DealershipImageKind = (typeof DEALERSHIP_IMAGE_KINDS)[number];

/** Setting (or, with a null path, removing) the dealership's logo or cover image. */
export const dealershipImageSchema = z.object({
  dealershipId: z.guid(),
  kind: z.enum(DEALERSHIP_IMAGE_KINDS),
  path: z
    .string()
    .max(300)
    .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg|png)$/)
    .nullable(),
});
