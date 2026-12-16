import { z } from 'zod';

// A member's review of a catalog part (Mahdy, 2026-12-16): 1 to 5 stars and, if they like, a comment.
// One per member per part. The database applies the same limits (part_reviews); these give the form
// its answers before anything is sent.

/** The longest comment a review can carry. */
export const PART_REVIEW_BODY_MAX = 1000;
/** How many reviews a part's screen lists (the member's own first, then the newest). */
export const PART_REVIEWS_SHOWN = 50;

const STARS = 'Choose 1 to 5 stars.';

/** Saving again changes the review the member already has on that part. */
export const partReviewSchema = z.object({
  // The catalog numbers its parts with a small integer.
  partId: z.number().int().positive().max(32767),
  rating: z.number(STARS).int(STARS).min(1, STARS).max(5, STARS),
  body: z
    .string()
    .trim()
    .max(PART_REVIEW_BODY_MAX, 'Keep your review under 1,000 characters.')
    .default(''),
});
export type PartReviewInput = z.input<typeof partReviewSchema>;

export const partReviewIdSchema = z.object({ reviewId: z.guid() });

/** What a part's reviews add up to. With none, there is no average. */
export type PartReviewSummary = { count: number; average: number | null };

/** An average as it is shown, always to one decimal: "4.0", "4.6". */
export const formatRating = (average: number) => average.toFixed(1);

/** "1 review", "12 reviews". */
export const reviewCountLabel = (count: number) => `${count} ${count === 1 ? 'review' : 'reviews'}`;

/** How a rating is read out: "4 out of 5 stars", "4.6 out of 5 stars". */
export const ratingLabel = (rating: number) =>
  `${Number.isInteger(rating) ? rating : formatRating(rating)} out of 5 stars`;
