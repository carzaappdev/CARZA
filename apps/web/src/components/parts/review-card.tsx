import type { ReactNode } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { WrenchIcon } from 'lucide-react';
import type { PartReview } from '@carza/db';
import { formatRelativeTime } from '@carza/shared';
import { UserAvatar } from '@/components/feed/user-avatar';
import { Stars } from './stars';

/**
 * One member's review of a part: who wrote it, their stars, when, whether they have the part on a
 * car in their garage (their own build list says so: Carza doesn't check it), and their comment.
 * `menu` sits at its top right, for someone else's review. `own` is the viewer's own: it says so.
 */
export function ReviewCard({
  review,
  own = false,
  menu,
}: {
  review: PartReview;
  own?: boolean;
  menu?: ReactNode;
}) {
  const { author, car } = review;
  const profile = `/u/${author.username}` as Route;
  return (
    <article className="flex gap-3">
      <Link href={profile} className="shrink-0 self-start" aria-hidden tabIndex={-1}>
        <UserAvatar name={author.display_name} path={author.avatar_path} badge={author.badge} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {own ? (
              <p className="text-muted-foreground text-[11px] font-bold tracking-wide uppercase">
                Your review
              </p>
            ) : null}
            <p className="flex min-w-0 items-baseline gap-x-1.5 text-[15px] leading-5">
              <Link href={profile} className="min-w-0 truncate font-semibold hover:underline">
                {author.display_name}
              </Link>
              <span className="text-muted-foreground min-w-0 shrink-[3] truncate">
                @{author.username}
              </span>
            </p>
            <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <Stars value={review.rating} className="text-foreground text-sm" />
              <time dateTime={review.createdAt} suppressHydrationWarning>
                {formatRelativeTime(review.createdAt)}
              </time>
              {review.edited ? <span>· Edited</span> : null}
            </p>
          </div>
          {menu}
        </div>
        {car ? (
          <p className="text-muted-foreground mt-1.5 flex items-center gap-1 text-xs font-semibold">
            <WrenchIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              On {own ? 'your' : 'their'} {car.year} {car.make} {car.model}
            </span>
          </p>
        ) : null}
        {review.body ? (
          <p className="mt-1.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
            {review.body}
          </p>
        ) : null}
      </div>
    </article>
  );
}
