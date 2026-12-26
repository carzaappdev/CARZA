import { z } from 'zod';
import {
  BODY_STYLES,
  DRIVETRAINS,
  FUEL_TYPES,
  LISTING_CONDITIONS,
  SALE_SOURCES,
  TRANSMISSIONS,
} from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { optionalNote as optionalText } from './dealer-leads';

/** A form field that is a choice from a list, or left blank. */
const optionalChoice = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.enum(values), z.literal('')])
    .default('')
    .transform((v) => v || undefined);

/** Whole numbers typed into a form (commas and spaces allowed: "6,140"). A field left out says `message` too. */
const wholeNumber = (message: string) =>
  z
    .union(
      [
        z.number(),
        z
          .string()
          .trim()
          .regex(/^[0-9][0-9, ]*$/, message),
      ],
      message,
    )
    .transform((v) => (typeof v === 'number' ? v : Number(v.replace(/[, ]/g, ''))))
    .pipe(z.int(message));

/** A whole-dollar amount typed into a form ("219,900" or "$219,900"). */
export const dollarAmount = (message: string) =>
  z
    .union([
      z.number(),
      z
        .string()
        .trim()
        .regex(/^\$?[0-9][0-9, ]*$/, message),
    ])
    .transform((v) => (typeof v === 'number' ? v : Number(v.replace(/[$, ]/g, ''))))
    .pipe(
      z.int(message).min(100, 'Enter at least $100.').max(10_000_000, 'Enter at most $10,000,000.'),
    );

/** The newest model year a dealer can list: next year's cars arrive early. */
export const maxListingYear = (now: Date = new Date()) => now.getFullYear() + 1;

/**
 * A dealer's car: the details on the approved Add Vehicle screen (year, make, model, trim, stock number,
 * VIN, mileage, asking price) plus the optional facts buyers see on the listing.
 */
export const dealerListingSchema = z.object({
  year: wholeNumber('Enter the model year.').pipe(
    z
      .int()
      .min(1900, 'Enter a year from 1900 on.')
      .refine((y) => y <= maxListingYear(), 'That model year isn’t out yet.'),
  ),
  makeId: wholeNumber('Choose a make.').pipe(z.int().min(1, 'Choose a make.')),
  modelId: wholeNumber('Choose a model.').pipe(z.int().min(1, 'Choose a model.')),
  trim: optionalText(80),
  stockNumber: z
    .string()
    .trim()
    .min(1, 'Enter your stock number.')
    .max(40, 'Use at most 40 characters.')
    .regex(/^[^\p{Cc}]+$/u, 'Remove the unusual characters.'),
  // 17 characters, no I, O or Q. Optional: not every car has its VIN to hand when it is first added.
  vin: z
    .string()
    .trim()
    .toUpperCase()
    .default('')
    .refine((v) => v === '' || /^[A-HJ-NPR-Z0-9]{17}$/.test(v), 'A VIN is 17 letters and numbers.')
    .transform((v) => v || undefined),
  mileage: wholeNumber('Enter the mileage.').pipe(
    z.int().min(0).max(2_000_000, 'That mileage is too high.'),
  ),
  /** The asking price, in whole dollars. */
  price: dollarAmount('Enter the asking price in dollars.'),
  // Left blank on the form, a car is used.
  condition: z
    .union([z.enum(LISTING_CONDITIONS), z.literal('')])
    .default('')
    .transform((v) => v || 'used'),
  bodyStyle: optionalChoice(BODY_STYLES),
  drivetrain: optionalChoice(DRIVETRAINS),
  transmission: optionalChoice(TRANSMISSIONS),
  fuelType: optionalChoice(FUEL_TYPES),
  exteriorColor: optionalText(40),
  interiorColor: optionalText(40),
  description: optionalText(LIMITS.listingDescriptionMaxLength),
});
export type DealerListing = z.infer<typeof dealerListingSchema>;

export const createDealerListingSchema = dealerListingSchema.extend({
  dealershipId: z.guid(),
  /** Put it on sale now, or keep it as a draft. */
  publish: z.boolean(),
});

/** Some of the cars of an imported list (logic/car-list.ts reads it). They arrive as drafts. */
export const importDealerListingsSchema = z.object({
  dealershipId: z.guid(),
  cars: z.array(dealerListingSchema).min(1).max(LIMITS.importCarsBatch),
});

export const updateDealerListingSchema = dealerListingSchema.extend({ listingId: z.guid() });

/**
 * What a dealer can do to a listing's state from the inventory screens. A draft is deleted for good; a
 * car that has been on sale is removed: off every screen, while the database keeps what happened to it.
 */
export const LISTING_STATE_ACTIONS = ['publish', 'pause', 'resume', 'delete', 'remove'] as const;
export type ListingStateAction = (typeof LISTING_STATE_ACTIONS)[number];
export const listingStateSchema = z.object({
  listingId: z.guid(),
  action: z.enum(LISTING_STATE_ACTIONS),
});

/** Recording that a car sold: where, for how much, and (optionally) on which day. */
export const recordSaleSchema = z.object({
  listingId: z.guid(),
  source: z.enum(SALE_SOURCES, 'Choose where the sale happened.'),
  /** What the car sold for, in whole dollars. */
  amount: dollarAmount('Enter the sale price in dollars.'),
  /** The day it sold (YYYY-MM-DD), if not today. */
  soldOn: z
    .string()
    .trim()
    .default('')
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Choose a date.')
    .transform((v) => v || undefined),
  note: optionalText(500),
});

const photoPath = z
  .string()
  .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/, 'That upload isn’t valid.');

/** Photos that were just uploaded to a listing's folder. */
export const addListingPhotosSchema = z
  .object({
    listingId: z.guid(),
    photos: z
      .array(
        z.object({
          path: photoPath,
          width: z.int().min(1).max(20000),
          height: z.int().min(1).max(20000),
        }),
      )
      .min(1)
      .max(LIMITS.listingPhotosMax),
  })
  // Each path must sit in this listing's own folder (the database checks it too).
  .refine((v) => v.photos.every((p) => p.path.startsWith(`${v.listingId}/`)), {
    message: 'That upload isn’t valid.',
  });

/** The listing's photos in their new order. The first is the cover. */
export const reorderListingPhotosSchema = z.object({
  listingId: z.guid(),
  photoIds: z.array(z.guid()).min(1).max(LIMITS.listingPhotosMax),
});

export const listingPhotoIdSchema = z.object({ photoId: z.guid() });

export const listingIdSchema = z.object({ listingId: z.guid() });
