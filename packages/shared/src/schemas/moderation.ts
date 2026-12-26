import { z } from 'zod';
import { LIMITS } from '../constants/limits';

/** Admin decision on a report: take the content down, or close it with no action. */
export const resolveReportSchema = z.object({
  reportId: z.guid(),
  decision: z.enum(['remove', 'dismiss']),
});

/** Admin: show (or stop showing) someone first in "who to follow". */
export const setFeaturedSchema = z.object({ userId: z.guid(), featured: z.boolean() });

/** Admin: approve someone as a Carza Creator (Collections replace My Garage), or take that back. */
export const setCreatorSchema = z.object({ userId: z.guid(), creator: z.boolean() });

/** Admin: give a member the verified badge (the blue check on their picture), or take it back. */
export const setVerifiedSchema = z.object({ userId: z.guid(), verified: z.boolean() });

/** Admin: suspend a member, saying why (only Carza's admins are shown it), or lift it (no reason). */
export const setSuspendedSchema = z.object({
  userId: z.guid(),
  reason: z.string().trim().min(1).max(LIMITS.suspensionReasonMaxLength).nullable(),
});
