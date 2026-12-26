'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { StarIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { PartReview } from '@carza/db';
import { PART_REVIEW_BODY_MAX, partReviewSchema } from '@carza/shared';
import { fieldClass } from '@/components/collections/fields';
import { Button } from '@/components/ui/button';
import { deletePartReview, savePartReview } from '@/lib/actions/part-reviews';
import { cn } from '@/lib/utils';
import { ReviewCard } from './review-card';

const STARS = [1, 2, 3, 4, 5] as const;

/**
 * The signed-in member's own review of a part: "Write a review" where they have none, their review
 * with Edit and Delete where they have one, and the form for either. A member has one review per
 * part, so the form changes the one they have. `locked` is where they can't write or change one (the
 * section says why): a review they already have is still theirs to delete.
 */
export function MyReview({
  partId,
  review,
  locked,
}: {
  partId: number;
  review: PartReview | null;
  locked: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [body, setBody] = useState(review?.body ?? '');
  /** What is wrong with the stars: none chosen. Said in the form, next to them. */
  const [starsError, setStarsError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setRating(review?.rating ?? 0);
    setBody(review?.body ?? '');
    setStarsError(null);
    setEditing(true);
  }

  /**
   * The screen catches up with what was saved, and stays "pending" until it has: the form closes
   * and the fresh review arrives in one step, so neither button can be pressed on a stale screen.
   */
  const settle = (done: string) => {
    toast.success(done);
    startTransition(() => {
      setEditing(false);
      router.refresh();
    });
  };

  function save() {
    // The form's own answer first. No stars chosen is the one mistake it leaves room for (the
    // comment's length is held by its field), and it is said next to the stars.
    const input = partReviewSchema.safeParse({ partId, rating, body });
    if (!input.success) {
      const issue = input.error.issues[0];
      if (issue?.path[0] === 'rating') setStarsError(issue.message);
      else toast.error(issue?.message ?? 'That review isn’t valid.');
      return;
    }
    startTransition(async () => {
      const result = await savePartReview(input.data);
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      settle(review ? 'Review updated' : 'Review posted');
    });
  }

  function remove() {
    if (!review || !window.confirm('Delete your review? This can’t be undone.')) return;
    startTransition(async () => {
      const result = await deletePartReview({ reviewId: review.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      settle('Review deleted');
    });
  }

  if (editing) {
    return (
      <form
        method="post"
        aria-label={review ? 'Edit your review' : 'Write a review'}
        className="bg-card flex flex-col gap-4 rounded-2xl border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {/* The message sits next to the star group, not in it: a radio group holds only radios. */}
        <div className="flex flex-col gap-2">
          <fieldset
            role="radiogroup"
            aria-labelledby={`${id}-stars`}
            aria-invalid={starsError ? true : undefined}
            aria-describedby={starsError ? `${id}-stars-error` : undefined}
            className="flex flex-col gap-2"
          >
            <legend id={`${id}-stars`} className="text-sm font-medium">
              Your rating
            </legend>
            <div className="flex gap-1">
              {STARS.map((n) => (
                <label
                  key={n}
                  className="has-focus-visible:ring-ring/50 relative cursor-pointer rounded-md p-1 has-focus-visible:ring-[3px]"
                >
                  <input
                    type="radio"
                    name={`${id}-rating`}
                    value={n}
                    checked={rating === n}
                    onChange={() => {
                      setRating(n);
                      setStarsError(null);
                    }}
                    className="sr-only"
                  />
                  <StarIcon
                    aria-hidden
                    className={cn(
                      'size-8',
                      n <= rating ? 'fill-current' : 'text-muted-foreground/50',
                    )}
                  />
                  <span className="sr-only">{n === 1 ? '1 star' : `${n} stars`}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {starsError ? (
            <p id={`${id}-stars-error`} role="alert" className="text-destructive text-sm">
              {starsError}
            </p>
          ) : null}
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-body`}>
          Your review (optional)
          <textarea
            id={`${id}-body`}
            className={`${fieldClass} h-auto min-h-[104px] resize-y py-2.5`}
            maxLength={PART_REVIEW_BODY_MAX}
            placeholder="How is it on your car?"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" className="rounded-full" disabled={pending}>
            {review ? 'Save changes' : 'Post review'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="rounded-full"
            disabled={pending}
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
        </div>
        <p className="text-muted-foreground text-xs leading-relaxed">
          Reviews are public, under your name. Write about the part as you know it: nothing paid
          for, and not about a part your own business sells.
        </p>
      </form>
    );
  }

  if (!review) {
    return locked ? null : (
      <Button type="button" variant="outline" className="h-11 rounded-full" onClick={open}>
        Write a review
      </Button>
    );
  }

  return (
    <div className="bg-card flex flex-col gap-3 rounded-2xl border p-4">
      <ReviewCard review={review} own />
      <div className="flex gap-2">
        {locked ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            disabled={pending}
            onClick={open}
          >
            Edit
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="rounded-full"
          disabled={pending}
          onClick={remove}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
