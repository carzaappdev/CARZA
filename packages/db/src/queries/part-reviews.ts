import { PART_REVIEWS_SHOWN, type PartReviewSummary } from '@carza/shared';
import type { TypedClient } from '../index';
import type { PostAuthor } from './posts';

// Members' reviews of catalog parts. Both functions run with the caller's own rights, so a review
// by someone the caller has blocked (or who has blocked the caller) is neither listed nor counted.

/** A review as a part's screen lists it. */
export type PartReview = {
  id: string;
  /** 1 to 5. */
  rating: number;
  /** '' where the member left only stars. */
  body: string;
  createdAt: string;
  /** The stars or the comment changed after it was written. */
  edited: boolean;
  author: PostAuthor;
  /** The author's car that has this part on its build, where one does. */
  car: { year: number; make: string; model: string } | null;
};

/** A part's reviews: the caller's own first, then the newest (see public.part_reviews_for). */
export async function getPartReviews(
  client: TypedClient,
  partId: number,
  limit = PART_REVIEWS_SHOWN,
): Promise<PartReview[]> {
  const { data, error } = await client.rpc('part_reviews_for', {
    p_part_id: partId,
    p_limit: limit,
  });
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    rating: r.rating,
    body: r.body,
    createdAt: r.created_at,
    edited: r.edited,
    author: {
      id: r.author_id,
      username: r.username,
      display_name: r.display_name,
      // The generated types call every column of a function's result non-null. These can be null,
      // and so can the car's three.
      avatar_path: r.avatar_path ?? null,
      badge: r.badge ?? null,
    },
    car:
      (r.car_year ?? null) === null
        ? null
        : { year: r.car_year, make: r.car_make, model: r.car_model },
  }));
}

/** How many reviews a part has, and their average to one decimal (none: no average). */
export async function getPartReviewSummary(
  client: TypedClient,
  partId: number,
): Promise<PartReviewSummary> {
  const { data, error } = await client.rpc('part_review_summary', { p_part_id: partId }).single();
  if (error) throw error;
  // Null with no reviews, whatever the generated type says.
  return { count: data.reviews, average: data.average ?? null };
}
