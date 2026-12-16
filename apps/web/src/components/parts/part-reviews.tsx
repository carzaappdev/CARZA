import type { Route } from 'next';
import Link from 'next/link';
import type { PartReview } from '@carza/db';
import { formatRating, reviewCountLabel, type PartReviewSummary } from '@carza/shared';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { Button } from '@/components/ui/button';
import { MyReview } from './my-review';
import { ReviewCard } from './review-card';
import { Stars } from './stars';

/**
 * A part's reviews, at the bottom of its screen (Mahdy, 2026-12-16): the average and how many there
 * are, the signed-in member's own review or the way to write one, then everyone else's, newest
 * first. A visitor reads them, and is asked to sign in to write one. Someone else's review can be
 * reported (and its author blocked) from its menu; Carza takes one down from the report.
 *
 * `closed` is for a part nobody can have yet (what Carza sells, before it is on sale): there is
 * nothing to write, and the section says so. Reviews it already has are still listed.
 */
export function PartReviews({
  partId,
  path,
  reviews,
  summary,
  viewerId,
  closed,
}: {
  partId: number;
  /** The part's own address, to come back to after signing in. */
  path: string;
  /** The viewer's own review first, if they have one (getPartReviews). */
  reviews: PartReview[];
  summary: PartReviewSummary;
  viewerId: string | null;
  closed: boolean;
}) {
  // The member's own review gets Edit and Delete, where reviews can be written.
  const mine = viewerId && !closed ? (reviews.find((r) => r.author.id === viewerId) ?? null) : null;
  const others = reviews.filter((r) => r !== mine);
  return (
    <section
      id="reviews"
      aria-labelledby="reviews-title"
      className="flex scroll-mt-20 flex-col gap-4 border-t pt-5"
    >
      <h2 id="reviews-title" className="font-display text-xl font-bold tracking-tight">
        Reviews
      </h2>
      {summary.average !== null ? (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {/* The stars say the number out loud; this is the same number for the eye. */}
          <span aria-hidden className="font-display text-3xl leading-none font-bold tracking-tight">
            {formatRating(summary.average)}
          </span>
          <Stars value={summary.average} className="text-xl" />
          <span className="text-muted-foreground text-sm">{reviewCountLabel(summary.count)}</span>
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">
          {closed ? 'Reviews open once this is on sale.' : 'No reviews yet.'}
        </p>
      )}

      {closed ? null : viewerId ? (
        <MyReview partId={partId} review={mine} />
      ) : (
        <Button asChild variant="outline" className="h-11 rounded-full">
          <Link href={`/sign-in?next=${encodeURIComponent(path)}` as Route}>
            Sign in to write a review
          </Link>
        </Button>
      )}

      {others.length ? (
        <ul className="divide-y">
          {others.map((review) => (
            <li key={review.id} className="py-4 first:pt-1 last:pb-1">
              <ReviewCard
                review={review}
                menu={
                  <SafetyMenu
                    targetType="part_review"
                    targetId={review.id}
                    owner={review.author}
                    viewerId={viewerId}
                    className="-mt-2 -mr-2 size-9"
                  />
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
      {summary.count > reviews.length ? (
        <p className="text-muted-foreground text-xs">
          Showing {reviews.length} of {reviewCountLabel(summary.count)}.
        </p>
      ) : null}
    </section>
  );
}
