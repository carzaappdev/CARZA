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
 * part, so the form changes the one they have.
 */
export function MyReview({ partId, review }: { partId: number; review: PartReview | null }) {
  const router = useRouter();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [body, setBody] = useState(review?.body ?? '');
  const [pending, startTransition] = useTransition();

  function open() {
    setRating(review?.rating ?? 0);
    setBody(review?.body ?? '');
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
    // The form's own answer first: no stars chosen is the usual one.
    const input = partReviewSchema.safeParse({ partId, rating, body });
    if (!input.success) {
      toast.error(input.error.issues[0]?.message ?? 'That review isn’t valid.');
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
        aria-label={review ? 'Edit your review' : 'Write a review'}
        className="bg-card flex flex-col gap-4 rounded-2xl border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Your rating</legend>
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
                  onChange={() => setRating(n)}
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
    return (
      <Button type="button" variant="outline" className="h-11 rounded-full" onClick={open}>
        Write a review
      </Button>
    );
  }

  return (
    <div className="bg-card flex flex-col gap-3 rounded-2xl border p-4">
      <ReviewCard review={review} own />
      <div className="flex gap-2">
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
