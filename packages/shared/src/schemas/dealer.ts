import { z } from 'zod';
import { DEALER_LOT_SIZES, type DealerLotSize, type VerificationStatus } from '../constants/enums';
import { US_STATE_CODES } from '../constants/us-states';
import { emailSchema, passwordSchema } from './auth';
import { optionalNote as optional } from './dealer-leads';
import { siteHost } from '../logic/parts-shop';

/** A text field that must be filled in: trimmed, between `min` and `max`, no control characters. */
export const requiredText = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .min(min, message)
    .max(max, `Use at most ${max} characters.`)
    .regex(/^[^\p{Cc}]*$/u, 'Remove the unusual characters.');

const required = requiredText;

/**
 * A business's website. Optional: blank is fine. Otherwise a full http(s) address on a plain host
 * name: anything else (another scheme, no scheme, not an address at all) is refused rather than
 * guessed at, and so is an address that names a user or a port before the host
 * ("https://bank.com@elsewhere.com" goes to elsewhere.com, whatever it looks like).
 */
export const dealerWebsiteSchema = optional(200).pipe(
  z
    .url({
      protocol: /^https?$/,
      hostname: z.regexes.domain,
      error: 'Enter the full address, starting with https://',
    })
    .refine(
      (address) => siteHost(address) !== null,
      'Enter the full address, starting with https://',
    )
    .optional(),
);

/** A box that must be ticked. Unticked boxes aren't sent at all, so this must be exactly 'on'. */
export const mustTick = (message: string) => z.literal('on', { error: message });

/** What the lot size ranges mean to a person. */
export const LOT_SIZE_LABELS: Record<DealerLotSize, string> = {
  '1-10': '1–10 vehicles',
  '11-25': '11–25 vehicles',
  '26-50': '26–50 vehicles',
  '51-100': '51–100 vehicles',
  '101-250': '101–250 vehicles',
  '251+': '251 or more vehicles',
  online: 'Online only (no lot)',
};

/** Where a dealership stands with Carza, in words. */
export const DEALERSHIP_STATUS_LABELS: Record<VerificationStatus, string> = {
  pending: 'Pending review',
  needs_info: 'More information needed',
  verified: 'Approved',
  rejected: 'Declined',
  suspended: 'Suspended',
};

/**
 * A dealership application. The ZIP code is looked up on the server to place the dealership.
 * Approval is Carza's decision alone: nothing here grants access.
 */
export const dealerApplicationSchema = z.object({
  legalName: required(2, 100, 'Enter the legal name on your dealer license.'),
  /** What buyers see. Left blank, the legal name is used. */
  publicName: optional(100).pipe(z.string().min(2, 'Use at least 2 characters.').optional()),
  licenseState: z.enum(US_STATE_CODES, 'Choose the state that issued your dealer license.'),
  // Formats differ from state to state, so only the shape is checked here. Carza verifies the number.
  licenseNumber: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, 'Enter your dealer license number.')
    .max(40, 'Use at most 40 characters.')
    .regex(/^[A-Z0-9][A-Z0-9 .\-/#]*$/, 'Use letters, numbers, spaces and - . / # only.'),
  addressLine1: required(3, 120, 'Enter the street address on your dealer license.'),
  addressLine2: optional(120),
  postalCode: z
    .string()
    .trim()
    .regex(/^[0-9]{5}$/, 'Enter a 5-digit ZIP code.'),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9()+\-. ]{7,20}$/, 'Enter a business phone number.'),
  lotSize: z.enum(DEALER_LOT_SIZES, 'Choose your approximate lot capacity.'),
  website: dealerWebsiteSchema,
  representativeName: required(2, 100, 'Enter your first and last name.'),
  representativeTitle: required(2, 80, 'Enter your job title.'),
  email: emailSchema,
  /** The applicant's time zone as their device reports it (e.g. America/Chicago). */
  timezone: z
    .string()
    .trim()
    .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){1,2}$/)
    .catch('America/Chicago'),
  validLicense: mustTick('Confirm the dealership holds an active, valid dealer license.'),
  authorized: mustTick('Confirm you are authorized to apply for this dealership.'),
  agreeReview: mustTick('Confirm you understand how Carza reviews applications.'),
});
export type DealerApplication = z.infer<typeof dealerApplicationSchema>;

const passwordPair = z.object({ password: z.string(), confirmPassword: z.string() });

/** Creating the login at the same time as applying (someone who has no Carza account yet). */
export const dealerAccountSchema = dealerApplicationSchema
  .extend({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords don't match.",
    path: ['confirmPassword'],
    // Reported along with the other fields' problems, not only once everything else is right.
    when: ({ value }) => passwordPair.safeParse(value).success,
  });

/** Correcting an open application and sending it back, with an optional note for Carza. */
export const dealerApplicationUpdateSchema = dealerApplicationSchema.extend({
  dealershipId: z.guid(),
  note: optional(1000),
});

/**
 * The application kept with a brand-new account until its email address is confirmed: everything but
 * the passwords. It is only a draft the person saved for themselves, so it is checked again in full
 * (dealerApplicationSchema) before anything is submitted.
 */
export const DEALER_DRAFT_KEY = 'dealer_application';
export function dealerApplicationDraft(input: Record<string, unknown>): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const key of Object.keys(dealerApplicationSchema.shape)) {
    const value = input[key];
    if (typeof value === 'string' && value.length <= 300) draft[key] = value;
  }
  return draft;
}

export const DEALER_DOCUMENT_KINDS = ['license', 'registration', 'authority', 'other'] as const;
export type DealerDocumentKind = (typeof DEALER_DOCUMENT_KINDS)[number];
export const DEALER_DOCUMENT_KIND_LABELS: Record<DealerDocumentKind, string> = {
  license: 'Dealer license',
  registration: 'Business registration',
  authority: 'Proof you’re authorized',
  other: 'Other document',
};
export const DEALER_DOCUMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const DEALER_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DEALER_DOCUMENTS_MAX = 12;

/** Recording an uploaded verification document. The path must be the one the server reserved. */
export const dealerDocumentSchema = z.object({
  dealershipId: z.guid(),
  kind: z.enum(DEALER_DOCUMENT_KINDS),
  path: z
    .string()
    .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/, 'That upload isn’t valid.'),
  /** Shown to Carza's reviewer only. Anything that isn't a plain file name is stripped. */
  fileName: z.string().transform(
    (s) =>
      s
        .replace(/[\p{Cc}/\\]/gu, ' ')
        .trim()
        .slice(0, 200) || 'document',
  ),
  contentType: z.enum(DEALER_DOCUMENT_TYPES),
});

export const dealerDocumentIdSchema = z.object({ documentId: z.guid() });

/** What a Carza admin can decide about a dealership. Mirrors review_dealer_application(). */
export const DEALER_REVIEW_ACTIONS = [
  'approve',
  'request_info',
  'decline',
  'suspend',
  'reinstate',
  'reopen',
  'review_website',
] as const;
export type DealerReviewAction = (typeof DEALER_REVIEW_ACTIONS)[number];

/** Decisions the dealership must be given a reason for. */
const NEEDS_MESSAGE: readonly DealerReviewAction[] = ['request_info', 'decline', 'suspend'];

export const reviewDealerApplicationSchema = z
  .object({
    dealershipId: z.guid(),
    action: z.enum(DEALER_REVIEW_ACTIONS),
    /**
     * The fingerprint of the application as the reviewer's screen showed it (dealer_review_version).
     * The decision is refused if anything changed since.
     */
    seenVersion: z.string().regex(/^[0-9a-f]{32}$/, 'Reload the page and look again.'),
    /** Shown to the dealership. */
    message: optional(1000),
    /** Kept for Carza only. */
    internalNote: optional(1000),
  })
  .refine((v) => !NEEDS_MESSAGE.includes(v.action) || v.message, {
    message: 'Say why, so the dealership knows what to do next.',
    path: ['message'],
  });
