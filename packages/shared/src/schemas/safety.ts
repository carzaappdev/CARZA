import { z } from 'zod';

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
 * Everything people can report: the social app's things, and (in the full app) a service shop's
 * listing or a parts business's shop page, each named by its business's id.
 */
export const REPORTABLE_TARGETS = [...SOCIAL_REPORT_TARGETS, 'service_shop', 'parts_shop'] as const;
export type ReportableTarget = (typeof REPORTABLE_TARGETS)[number];

export const reportSchema = z.object({
  targetType: z.enum(REPORTABLE_TARGETS),
  targetId: z.guid(),
  reason: z.enum(SOCIAL_REPORT_REASONS.map(([value]) => value)),
  details: z.string().trim().max(2000, 'Keep it under 2,000 characters.').default(''),
});
export type ReportInput = z.infer<typeof reportSchema>;

export const setBlockedSchema = z.object({ userId: z.guid(), blocked: z.boolean() });
