import { z } from 'zod';
import { SERVICE_CATEGORY_SLUGS } from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { US_STATE_CODES } from '../constants/us-states';
import { emailSchema, passwordSchema } from './auth';
import {
  DEALER_REVIEW_ACTIONS,
  dealerWebsiteSchema,
  mustTick,
  requiredText,
  type DealerReviewAction,
} from './dealer';
import { optionalNote as optional } from './dealer-leads';
import { openingHoursSchema } from './dealer-team';

// Service shops and parts businesses: what they send Carza to be approved, and what an approved one
// can change afterwards. Approval is Carza's decision alone: nothing here grants access or publishes
// anything.

/** The two kinds of shop a business can be, next to (or instead of) selling cars. */
export const SHOP_KINDS = ['service', 'parts'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

const zip = z
  .string()
  .trim()
  .regex(/^[0-9]{5}$/, 'Enter a 5-digit ZIP code.');
const phone = z
  .string()
  .trim()
  .regex(/^[0-9()+\-. ]{7,20}$/, 'Enter a business phone number.');

/**
 * What every shop application says about the business itself, for Carza's review. None of it is
 * public: the legal name, the registration, where the business is and the person applying stay
 * between the business and Carza. (A shop chooses separately what its listing shows.)
 */
const business = {
  legalName: requiredText(2, 100, 'Enter the legal name of your business.'),
  registrationState: z.enum(US_STATE_CODES, 'Choose the state your business is registered in.'),
  // Optional, and its format differs from state to state: only the shape is checked.
  registrationNumber: optional(40).pipe(
    z
      .string()
      .toUpperCase()
      .min(3, 'Use at least 3 characters.')
      .regex(/^[A-Z0-9][A-Z0-9 .\-/#]*$/, 'Use letters, numbers, spaces and - . / # only.')
      .optional(),
  ),
  /** Where the business is. A shop that comes to its customers gives the address it works from. */
  addressLine1: requiredText(3, 120, 'Enter your business’s street address.'),
  addressLine2: optional(120),
  /** Also places the shop: members find shops by distance from their own ZIP code. */
  postalCode: zip,
  representativeName: requiredText(2, 100, 'Enter your first and last name.'),
  representativeTitle: requiredText(2, 80, 'Enter your job title.'),
  email: emailSchema,
  /** The applicant's time zone as their device reports it (e.g. America/Chicago). */
  timezone: z
    .string()
    .trim()
    .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){1,2}$/)
    .catch('America/Chicago'),
  authorized: mustTick('Confirm you are authorized to apply for this business.'),
  agreeReview: mustTick('Confirm you understand how Carza reviews applications.'),
};

/** The services a shop is listed under: at least one, each once. */
const categories = z
  .array(z.enum(SERVICE_CATEGORY_SLUGS))
  .min(1, 'Choose at least one service.')
  .transform((chosen) => SERVICE_CATEGORY_SLUGS.filter((slug) => chosen.includes(slug)));

/** A ticked box that may also be left alone: "on" from a form, a boolean from code. */
const ticked = z
  .union([z.boolean(), z.literal('on'), z.literal('')])
  .default(false)
  .transform(Boolean);

/**
 * A service shop's application. The ZIP code is looked up on the server to place the shop. What members
 * will see once Carza approves it: the name, the services, the description, the phone number, the
 * website (once Carza has checked it), the city and state, and the street address only if the shop
 * says so (`showAddress`: a mobile service leaves it off).
 */
export const serviceApplicationSchema = z.object({
  ...business,
  /** What members see. Left blank, the legal name is used. */
  publicName: optional(100).pipe(z.string().min(2, 'Use at least 2 characters.').optional()),
  categories,
  description: optional(2000),
  showAddress: ticked,
  /** The number members call, and how Carza reaches the business. */
  phone,
  website: dealerWebsiteSchema,
});
export type ServiceApplication = z.infer<typeof serviceApplicationSchema>;

const passwordPair = z.object({ password: z.string(), confirmPassword: z.string() });

/** Creating the login at the same time as applying (someone who has no Carza account yet). */
export const serviceAccountSchema = serviceApplicationSchema
  .extend({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords don't match.",
    path: ['confirmPassword'],
    when: ({ value }) => passwordPair.safeParse(value).success,
  });

/** Correcting an open application and sending it back, with an optional note for Carza. */
export const serviceApplicationUpdateSchema = serviceApplicationSchema.extend({
  dealershipId: z.guid(),
  note: optional(1000),
});

/**
 * The application kept with a brand-new account until its email address is confirmed: everything but
 * the passwords, as the form sent it. Only a draft the person saved for themselves, so it is checked
 * again in full (serviceApplicationSchema) before anything is submitted.
 */
export const SERVICE_DRAFT_KEY = 'service_application';
export function serviceApplicationDraft(input: Record<string, unknown>): Record<string, string> {
  const draft: Record<string, string> = {};
  for (const key of Object.keys(serviceApplicationSchema.shape)) {
    const value = key === 'categories' ? serviceCategoriesField(input[key]) : input[key];
    if (typeof value === 'string' && value.length <= 2000) draft[key] = value;
  }
  return draft;
}

/** The chosen services as one text field (a draft is text only), and back. */
export const serviceCategoriesField = (value: unknown) =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'string').join(',') : value;
export const serviceCategoriesFromField = (value: string | undefined) =>
  (value ?? '').split(',').filter(Boolean);

/** A draft as the application schema reads it: the services as a list again. */
export const serviceApplicationFromDraft = (draft: Record<string, string>) => ({
  ...draft,
  categories: serviceCategoriesFromField(draft.categories),
});

/**
 * What an approved shop can change on its own listing. The name is fixed once approved, and the logo,
 * cover image and website are the business's (its settings). The street address here is the one the
 * listing shows: left blank, only the city and state show.
 */
export const serviceListingSchema = z.object({
  dealershipId: z.guid(),
  categories,
  description: optional(2000),
  addressLine1: optional(120).pipe(z.string().min(3, 'Enter the street address.').optional()),
  addressLine2: optional(120),
  postalCode: zip,
  phone,
  /** Null when no day is open: the listing then shows no hours at all. */
  hours: openingHoursSchema.nullable(),
});
export type ServiceListing = z.infer<typeof serviceListingSchema>;

/** A member's first message to a service shop. */
export const messageServiceShopSchema = z.object({
  dealershipId: z.guid(),
  body: z
    .string()
    .trim()
    .min(1, 'Write a message first.')
    .max(LIMITS.messageMaxLength, 'Messages can be up to 4,000 characters.'),
});

/**
 * What a Carza admin can decide about a shop: the same decisions, in the same states, as for a
 * dealership (review_shop_application() mirrors review_dealer_application(); see dealerReviewActions).
 */
const SHOP_REVIEW_ACTIONS = DEALER_REVIEW_ACTIONS;

/** Decisions the shop must be given a reason for. */
const NEEDS_MESSAGE: readonly DealerReviewAction[] = ['request_info', 'decline', 'suspend'];

export const reviewShopApplicationSchema = z
  .object({
    dealershipId: z.guid(),
    kind: z.enum(SHOP_KINDS),
    action: z.enum(SHOP_REVIEW_ACTIONS),
    /**
     * The fingerprint of the application as the reviewer's screen showed it (shop_review_version).
     * The decision is refused if anything changed since.
     */
    seenVersion: z.string().regex(/^[0-9a-f]{32}$/, 'Reload the page and look again.'),
    /** Shown to the shop. */
    message: optional(1000),
    /** Kept for Carza only. */
    internalNote: optional(1000),
  })
  .refine((v) => !NEEDS_MESSAGE.includes(v.action) || v.message, {
    message: 'Say why, so the shop knows what to do next.',
    path: ['message'],
  });

/** Taking a listing off Services for a while, or putting it back. */
export const pauseServiceListingSchema = z.object({
  dealershipId: z.guid(),
  paused: z.boolean(),
});
