import { StarIcon } from 'lucide-react';
import { ratingLabel } from '@carza/shared';
import { cn } from '@/lib/utils';

const FIVE = [1, 2, 3, 4, 5] as const;

/**
 * A rating out of five as stars: one review's whole stars, or an average filled to the tenth. Read
 * out in words ("4.6 out of 5 stars"). Its size follows the text size it is given.
 */
export function Stars({ value, className }: { value: number; className?: string }) {
  const row = (filled: boolean) =>
    FIVE.map((n) => (
      <StarIcon
        key={n}
        aria-hidden
        className={cn('size-[1em] shrink-0', filled ? 'fill-current' : 'text-muted-foreground/50')}
      />
    ));
  return (
    <span
      role="img"
      aria-label={ratingLabel(value)}
      className={cn('relative inline-flex h-[1em] w-[5em] shrink-0 text-base', className)}
    >
      <span className="flex">{row(false)}</span>
      {/* The filled stars, cut off where the rating ends. */}
      <span
        className="absolute inset-y-0 left-0 overflow-hidden"
        style={{ width: `${Math.min(Math.max(value, 0), 5) * 20}%` }}
      >
        <span className="flex w-[5em]">{row(true)}</span>
      </span>
    </span>
  );
}
