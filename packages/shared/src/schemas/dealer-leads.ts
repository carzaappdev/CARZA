import { z } from 'zod';
import { LEAD_STATUSES } from '../constants/enums';
import { messageBody } from './message';

/** Optional text (a note, a trim level, a suite number): trimmed, and absent when left blank. */
export const optionalNote = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .default('')
    .transform((s) => s || undefined);

/** A date and time as a datetime-local input gives it: "2026-12-12T15:30". No time zone yet. */
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Choose a date and time.');

/** When a test drive is. A year typed wrong ("2062") is caught here. */
const testDriveTime = localDateTime.refine(
  (time) => Date.parse(`${time}Z`) < Date.now() + 365 * 86_400_000,
  'Choose a time within the next year.',
);

/** A buyer's first message to the dealer about a car. */
export const messageDealerSchema = z.object({ listingId: z.guid(), body: messageBody });

export const leadStatusSchema = z.object({
  conversationId: z.guid(),
  status: z.enum(LEAD_STATUSES),
});

/**
 * A buyer asking for a test drive: one to three times that suit them, in the dealership's own time
 * zone (the server knows which that is), and an optional note.
 */
export const requestTestDriveSchema = z.object({
  listingId: z.guid(),
  times: z
    .array(localDateTime)
    .min(1, 'Choose at least one time.')
    .max(3, 'Choose up to three times.')
    .refine((times) => new Set(times).size === times.length, 'Choose different times.'),
  note: optionalNote(1000),
});

/** The dealer's answer: confirm at a time (one the buyer offered, or another), or decline. */
export const respondTestDriveSchema = z
  .object({
    requestId: z.guid(),
    decision: z.enum(['confirm', 'decline']),
    /** Required to confirm. In the dealership's time zone. */
    time: z.union([testDriveTime, z.literal('')]).default(''),
    note: optionalNote(1000),
  })
  .refine((v) => v.decision === 'decline' || v.time !== '', {
    message: 'Choose the time you’re confirming.',
    path: ['time'],
  });

/** Moving a confirmed test drive. In the dealership's time zone. */
export const rescheduleTestDriveSchema = z.object({
  requestId: z.guid(),
  time: testDriveTime,
  note: optionalNote(1000),
});

/** Cancelling a test drive (either side), with an optional word of explanation. */
export const cancelTestDriveSchema = z.object({ requestId: z.guid(), note: optionalNote(1000) });

export const testDriveIdSchema = z.object({ requestId: z.guid() });

/** The dealership's message to the buyer of a test drive. */
export const messageTestDriveBuyerSchema = z.object({ requestId: z.guid(), body: messageBody });
