import { z } from 'zod';
import { SERVICE_CATEGORY_SLUGS } from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { US_STATE_CODES } from '../constants/us-states';
import { PART_CATEGORIES } from '../logic/garage';
import {
  PART_PRICE_MAX_CENTS,
  PART_PRICE_MIN_CENTS,
  isPartLink,
  isWebAddress,
  parsePartPrice,
} from '../logic/parts-shop';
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
import { videoFileProblem } from './reel';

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

/** The name members see. Left blank, the legal name is used. */
const publicName = optional(100).pipe(z.string().min(2, 'Use at least 2 characters.').optional());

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
  publicName,
  categories,
  description: optional(2000),
  showAddress: ticked,
  /** The number members call, and how Carza reaches the business. */
  phone,
  website: dealerWebsiteSchema,
});
export type ServiceApplication = z.infer<typeof serviceApplicationSchema>;

/** What a parts business sells: at least one kind of part, each once, in the catalog's order. */
const partCategories = z
  .array(z.enum(PART_CATEGORIES))
  .min(1, 'Choose at least one kind of part.')
  .transform((chosen) => PART_CATEGORIES.filter((category) => chosen.includes(category)));

/**
 * A parts business's website. Required: it is where members buy, and every price it posts links to
 * it. It must be a plain address (isWebAddress), or no link could ever be matched to it.
 */
const storeWebsite = z
  .string()
  .trim()
  .min(1, 'Enter the address of your store’s website.')
  .max(200, 'Use at most 200 characters.')
  .refine(isWebAddress, 'Enter the full address, starting with https://');

/**
 * A parts business's application. What members will see once Carza approves it: the name, what it
 * sells, the description, the city and state, the website (once Carza has checked it), and the phone
 * number only if the business says so (`showPhone`: an online store may want none).
 */
export const partsApplicationSchema = z.object({
  ...business,
  publicName,
  categories: partCategories,
  description: optional(2000),
  /** How Carza reaches the business. */
  phone,
  showPhone: ticked,
  website: storeWebsite,
});
export type PartsApplication = z.infer<typeof partsApplicationSchema>;

const passwordPair = z.object({ password: z.string(), confirmPassword: z.string() });
const passwords = { password: passwordSchema, confirmPassword: z.string() };
const passwordsMatch = (v: { password: string; confirmPassword: string }) =>
  v.password === v.confirmPassword;
const passwordsDiffer = {
  message: "Passwords don't match.",
  path: ['confirmPassword'],
  when: ({ value }: { value: unknown }) => passwordPair.safeParse(value).success,
};

/** Creating the login at the same time as applying (someone who has no Carza account yet). */
export const serviceAccountSchema = serviceApplicationSchema
  .extend(passwords)
  .refine(passwordsMatch, passwordsDiffer);
export const partsAccountSchema = partsApplicationSchema
  .extend(passwords)
  .refine(passwordsMatch, passwordsDiffer);

/** Correcting an open application and sending it back, with an optional note for Carza. */
const correction = { dealershipId: z.guid(), note: optional(1000) };
export const serviceApplicationUpdateSchema = serviceApplicationSchema.extend(correction);
export const partsApplicationUpdateSchema = partsApplicationSchema.extend(correction);

/** The chosen services or kinds of part as one text field (a draft is text only), and back. */
const categoriesField = (value: unknown) =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'string').join(',') : value;
export const categoriesFromField = (value: string | undefined) =>
  (value ?? '').split(',').filter(Boolean);

/**
 * The application kept with a brand-new account until its email address is confirmed: everything but
 * the passwords, as the form sent it. Only a draft the person saved for themselves, so it is checked
 * again in full (the kind's application schema) before anything is submitted.
 */
const draftOf =
  (shape: Record<string, unknown>) =>
  (input: Record<string, unknown>): Record<string, string> => {
    const draft: Record<string, string> = {};
    for (const key of Object.keys(shape)) {
      const value = key === 'categories' ? categoriesField(input[key]) : input[key];
      if (typeof value === 'string' && value.length <= 2000) draft[key] = value;
    }
    return draft;
  };
export const SERVICE_DRAFT_KEY = 'service_application';
export const serviceApplicationDraft = draftOf(serviceApplicationSchema.shape);
export const PARTS_DRAFT_KEY = 'parts_application';
export const partsApplicationDraft = draftOf(partsApplicationSchema.shape);

/** A draft as an application schema reads it: the categories as a list again. */
export const applicationFromDraft = (draft: Record<string, string>) => ({
  ...draft,
  categories: categoriesFromField(draft.categories),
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

/** Taking a shop's listing or shop page off Carza for a while, or putting it back. */
export const pauseShopSchema = z.object({
  dealershipId: z.guid(),
  paused: z.boolean(),
});

// A service shop's portfolio: photos and videos of its work, on its listing, in the shop's own order.

const NOT_AN_UPLOAD = 'That upload isn’t valid.';
/** A file the upload endpoint named: `{the shop's id}/{uuid}.{ext}`. */
const uploaded = (ext: string) =>
  z.string().regex(new RegExp(`^[0-9a-f-]{36}/[0-9a-f-]{36}\\.(${ext})$`), NOT_AN_UPLOAD);
const pixels = z.int().min(1).max(20000);
/** Every file sits in this shop's own folder (the database checks it too). */
const inShopFolder = (dealershipId: string, paths: string[]) =>
  paths.every((path) => path.startsWith(`${dealershipId}/`));

/** Photos that were just uploaded to a shop's folder, to go at the end of its portfolio. */
export const addPortfolioPhotosSchema = z
  .object({
    dealershipId: z.guid(),
    photos: z
      .array(z.object({ path: uploaded('jpg|png|webp'), width: pixels, height: pixels }))
      .min(1)
      .max(LIMITS.shopPortfolioMax),
  })
  .refine(
    (v) =>
      inShopFolder(
        v.dealershipId,
        v.photos.map((p) => p.path),
      ),
    { message: NOT_AN_UPLOAD },
  );

/** A video that was just uploaded, with the still picture shown until it plays. */
export const addPortfolioVideoSchema = z
  .object({
    dealershipId: z.guid(),
    videoPath: uploaded('mp4|mov|webm'),
    posterPath: uploaded('jpg|png|webp'),
    width: pixels,
    height: pixels,
    durationSeconds: z
      .number()
      .positive()
      .max(LIMITS.reelMaxSeconds + 1, 'Videos can be up to 3 minutes.'),
  })
  .refine((v) => inShopFolder(v.dealershipId, [v.videoPath, v.posterPath]), {
    message: NOT_AN_UPLOAD,
  });

/** The portfolio in its new order: every item, once. */
export const reorderPortfolioSchema = z.object({
  dealershipId: z.guid(),
  itemIds: z.array(z.guid()).min(1).max(LIMITS.shopPortfolioMax),
});

export const portfolioItemSchema = z.object({ itemId: z.guid() });

/** Why a picked video can't go in a portfolio, or null if it can: a reel's limits, in its own words. */
export const portfolioVideoProblem = videoFileProblem(
  'Videos can be up to 3 minutes. Trim it and try again.',
);

/**
 * What an approved parts business can change on its own shop page. The name is fixed once approved,
 * and the logo, cover image and website are the business's (its settings). A phone number is shown
 * only if one is given here.
 */
export const partsShopSchema = z.object({
  dealershipId: z.guid(),
  categories: partCategories,
  description: optional(2000),
  /** Where the business is based: the page shows the city and state. */
  postalCode: zip,
  phone: optional(20).pipe(phone.optional()),
});
export type PartsShop = z.infer<typeof partsShopSchema>;

/**
 * Adding a shop to a business Carza has already approved for something else: a dealership adds its
 * service department, a service shop adds a parts counter. Carza knows the business, so only the new
 * shop is asked about: what members will see of it (what an approved shop can change later, without
 * the opening hours), the name it goes by (left blank, the business's), and who is applying. `note`
 * goes with a correction: what changed, for Carza.
 */
const addition = {
  publicName,
  registrationNumber: business.registrationNumber,
  representativeName: business.representativeName,
  representativeTitle: business.representativeTitle,
  authorized: business.authorized,
  agreeReview: business.agreeReview,
  note: optional(1000),
};
export const serviceAdditionSchema = serviceListingSchema.omit({ hours: true }).extend(addition);
export type ServiceAddition = z.infer<typeof serviceAdditionSchema>;
export const partsAdditionSchema = partsShopSchema.extend(addition);
export type PartsAddition = z.infer<typeof partsAdditionSchema>;

const PRICE = 'Enter a price between $0.01 and $100,000, like 249.99.';
const catalogPart = z.coerce.number().int().min(1).max(32767);

/**
 * A parts business's own price and link for one part of Carza's catalog. The link is the part's page
 * on the business's own website: which website that is, and that the link is on it, is checked on the
 * server against the business's record (isSameSite) and again by the database.
 */
export const partOfferSchema = z.object({
  dealershipId: z.guid(),
  partId: catalogPart,
  /** As typed ("675", "$1,299.99"); kept in cents. */
  price: z
    .string()
    .transform((text) => parsePartPrice(text) ?? Number.NaN)
    .pipe(
      z.number({ error: PRICE }).min(PART_PRICE_MIN_CENTS, PRICE).max(PART_PRICE_MAX_CENTS, PRICE),
    ),
  url: z
    .string()
    .trim()
    .refine(
      isPartLink,
      'Enter the full address of this part on your website, starting with https://',
    ),
});
export type PartOffer = z.infer<typeof partOfferSchema>;

/** Taking a price off a part. */
export const removePartOfferSchema = z.object({ dealershipId: z.guid(), partId: catalogPart });

// Photos a parts business adds to a part it has priced (the owner, 2026-12-16): up to 4, in the
// seller's own order. They belong to the price, and go when it goes.

/** One of those photos: the id the database gave it. (The photo grid hands ids round as text.) */
const partPhotoId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** Photos that were just uploaded to the business's folder, to go after the ones the price has. */
export const addPartPhotosSchema = z
  .object({
    dealershipId: z.guid(),
    partId: catalogPart,
    photos: z
      .array(z.object({ path: uploaded('jpg|png|webp') }))
      .min(1)
      .max(LIMITS.partPhotosMax),
  })
  .refine(
    (v) =>
      inShopFolder(
        v.dealershipId,
        v.photos.map((p) => p.path),
      ),
    { message: NOT_AN_UPLOAD },
  );

/** A price's photos in their new order: every one, once. */
export const reorderPartPhotosSchema = z.object({
  dealershipId: z.guid(),
  partId: catalogPart,
  photoIds: z.array(partPhotoId).min(1).max(LIMITS.partPhotosMax),
});

export const partPhotoSchema = z.object({ photoId: partPhotoId });
