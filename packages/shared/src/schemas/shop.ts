import { z } from 'zod';
import { SERVICE_CATEGORY_SLUGS } from '../constants/enums';
import { US_STATE_CODES } from '../constants/us-states';
import { emailSchema, passwordSchema } from './auth';
import { dealerWebsiteSchema, mustTick, requiredText } from './dealer';
import { optionalNote as optional } from './dealer-leads';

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
 * public: the legal name, the registration and the person applying stay between the business and Carza.
 */
const business = {
  legalName: requiredText(2, 100, 'Enter the legal name of your business.'),
  registrationState: z.enum(US_STATE_CODES, 'Choose the state your business is registered in.'),
  // Optional, and its format differs from state to state: only the shape is checked.
  registrationNumber: optional(40).pipe(
    z
      .string()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9 .\-/#]*$/, 'Use letters, numbers, spaces and - . / # only.')
      .optional(),
  ),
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

/** What members see on a service shop's listing. */
const serviceListing = {
  categories,
  description: optional(2000),
  /** Shown on the listing. Left blank (a mobile service), only the city and state show. */
  addressLine1: optional(120),
  addressLine2: optional(120),
  /** Places the shop: members find shops by distance from their own ZIP code. */
  postalCode: zip,
  /** The number members call. */
  phone,
};

/** A service shop's application. The ZIP code is looked up on the server to place the shop. */
export const serviceApplicationSchema = z.object({
  ...business,
  /** What members see. Left blank, the legal name is used. */
  publicName: optional(100).pipe(z.string().min(2, 'Use at least 2 characters.').optional()),
  ...serviceListing,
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

/** What an approved shop can change on its own listing. The name is fixed once approved. */
export const serviceListingSchema = z.object({
  dealershipId: z.guid(),
  ...serviceListing,
});
export type ServiceListing = z.infer<typeof serviceListingSchema>;

/** Taking a listing off Services for a while, or putting it back. */
export const pauseServiceListingSchema = z.object({
  dealershipId: z.guid(),
  paused: z.boolean(),
});
