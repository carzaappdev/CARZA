import { z } from 'zod';
import { REPORT_REASONS, REPORT_TARGETS, type ReportTarget } from '../constants/enums';

/** What people can report in the social app. */
export const SOCIAL_REPORT_TARGETS = ['post', 'reel', 'event', 'user', 'message'] as const;
export type SocialReportTarget = (typeof SOCIAL_REPORT_TARGETS)[number];

/** Reasons offered for social content, in the order shown, with their labels. */
export const SOCIAL_REPORT_REASONS = [
  ['spam', 'Spam'],
  ['offensive', 'Harassment, hate or nudity'],
  ['scam', 'Scam or fraud'],
  ['misleading', 'False or misleading'],
  ['other', 'Something else'],
] as const;

/**
 * Reasons offered for a car for sale: what goes wrong with a listing first, and the one only a car
 * can have (it isn't the seller's to sell). A reason both lists have carries the same label in both.
 */
export const LISTING_REPORT_REASONS = [
  ['scam', 'Scam or fraud'],
  ['misleading', 'False or misleading'],
  ['stolen', 'Stolen, or not theirs to sell'],
  ['spam', 'Spam'],
  ['offensive', 'Harassment, hate or nudity'],
  ['other', 'Something else'],
] as const;

/**
 * Everything people can report: the social app's things, and (in the full app) a car for sale, a
 * dealership, a service shop's listing, a parts business's shop page or a member's review of a
 * part. A business is named by its own id, whichever of its pages is reported. This is every kind of
 * thing the database takes a report on.
 */
export const REPORTABLE_TARGETS = REPORT_TARGETS;
export type ReportableTarget = ReportTarget;

/** The reasons offered for a thing, in the order shown. */
export const reportReasonsFor = (target: ReportableTarget) =>
  target === 'listing' ? LISTING_REPORT_REASONS : SOCIAL_REPORT_REASONS;

export const reportSchema = z
  .object({
    targetType: z.enum(REPORTABLE_TARGETS),
    targetId: z.guid(),
    reason: z.enum(REPORT_REASONS),
    details: z.string().trim().max(2000, 'Keep it under 2,000 characters.').default(''),
  })
  .refine((r) => reportReasonsFor(r.targetType).some(([value]) => value === r.reason), {
    path: ['reason'],
    message: 'Choose one of the reasons offered.',
  });
export type ReportInput = z.infer<typeof reportSchema>;

export const setBlockedSchema = z.object({ userId: z.guid(), blocked: z.boolean() });
