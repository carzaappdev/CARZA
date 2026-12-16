import { describe, expect, it } from 'vitest';
import {
  PART_REVIEW_BODY_MAX,
  formatRating,
  partReviewIdSchema,
  partReviewSchema,
  ratingLabel,
  reviewCountLabel,
} from './part-review';

describe('partReviewSchema', () => {
  it('takes 1 to 5 whole stars, with or without a comment', () => {
    for (const rating of [1, 2, 3, 4, 5])
      expect(partReviewSchema.parse({ partId: 7, rating })).toEqual({
        partId: 7,
        rating,
        body: '',
      });
    expect(partReviewSchema.parse({ partId: 7, rating: 4, body: '  Woke the car up.\n ' })).toEqual(
      { partId: 7, rating: 4, body: 'Woke the car up.' },
    );
  });

  it('asks for stars when none, a fraction or too many were chosen', () => {
    for (const rating of [0, 6, -1, 4.5, Number.NaN, undefined, null, '5']) {
      const result = partReviewSchema.safeParse({ partId: 7, rating });
      expect(result.success, String(rating)).toBe(false);
      expect(result.error?.issues[0]?.message, String(rating)).toBe('Choose 1 to 5 stars.');
    }
  });

  it('keeps a comment to 1,000 characters, counted after trimming', () => {
    const longest = 'a'.repeat(PART_REVIEW_BODY_MAX);
    expect(partReviewSchema.parse({ partId: 7, rating: 5, body: ` ${longest} ` }).body).toBe(
      longest,
    );
    const result = partReviewSchema.safeParse({ partId: 7, rating: 5, body: `${longest}a` });
    expect(result.error?.issues[0]?.message).toBe('Keep your review under 1,000 characters.');
  });

  it('needs a part from the catalog', () => {
    for (const partId of [0, -3, 1.5, '7', undefined])
      expect(partReviewSchema.safeParse({ partId, rating: 5 }).success, String(partId)).toBe(false);
  });
});

describe('partReviewIdSchema', () => {
  it('takes a review’s id and nothing else', () => {
    const reviewId = '0b0f6a3e-58a4-4f0e-9d0c-2f3c1f1f7a10';
    expect(partReviewIdSchema.parse({ reviewId })).toEqual({ reviewId });
    expect(partReviewIdSchema.safeParse({ reviewId: '7' }).success).toBe(false);
  });
});

describe('how reviews are worded', () => {
  it('shows an average to one decimal', () => {
    expect(formatRating(4)).toBe('4.0');
    expect(formatRating(4.6)).toBe('4.6');
    expect(formatRating(3.25)).toBe('3.3');
  });

  it('counts reviews in words', () => {
    expect(reviewCountLabel(1)).toBe('1 review');
    expect(reviewCountLabel(0)).toBe('0 reviews');
    expect(reviewCountLabel(12)).toBe('12 reviews');
  });

  it('reads a rating out: whole stars for one review, one decimal for an average', () => {
    expect(ratingLabel(4)).toBe('4 out of 5 stars');
    expect(ratingLabel(4.6)).toBe('4.6 out of 5 stars');
  });
});
