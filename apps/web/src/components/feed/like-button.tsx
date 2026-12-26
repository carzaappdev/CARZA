'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useOptimistic, useState, useTransition } from 'react';
import { HeartIcon } from 'lucide-react';
import { toast } from 'sonner';
import { formatCount } from '@carza/shared';
import { setPostLiked } from '@/lib/actions/posts';
import { setReelLiked } from '@/lib/actions/reels';
import { feel } from '@/lib/iphone-app';
import { cn } from '@/lib/utils';
import { actionClass } from './post-actions';
import { pathOf, type PostKind } from './post-kind';

export function LikeButton({
  kind,
  id,
  liked,
  count,
  signedIn,
  onVisitor,
}: {
  kind: PostKind;
  id: string;
  liked: boolean;
  count: number;
  signedIn: boolean;
  /** Nobody is signed in, in the full app: a tap asks them to join instead of liking. */
  onVisitor?: () => void;
}) {
  const [confirmed, setConfirmed] = useState({ liked, count });
  const [optimistic, setOptimistic] = useOptimistic(confirmed);
  const [, startTransition] = useTransition();
  const content = (
    <>
      <HeartIcon
        aria-hidden
        className={cn(
          'size-[18px] transition-transform duration-150',
          optimistic.liked && 'scale-110 fill-rose-500 text-rose-500',
        )}
      />
      {optimistic.count > 0 ? (
        <span className={cn('tabular-nums', optimistic.liked && 'text-rose-500')}>
          {formatCount(optimistic.count)}
        </span>
      ) : null}
    </>
  );

  if (!signedIn && !onVisitor) {
    return (
      <Link
        href={`/sign-in?next=${encodeURIComponent(pathOf(kind, id))}` as Route}
        className={actionClass}
        aria-label={`Sign in to like. ${likes(optimistic.count)}`}
      >
        {content}
      </Link>
    );
  }

  if (onVisitor) {
    return (
      <button
        type="button"
        className={actionClass}
        aria-haspopup="dialog"
        aria-label={`Like, ${likes(optimistic.count)}`}
        onClick={onVisitor}
      >
        {content}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={actionClass}
      aria-pressed={optimistic.liked}
      // Stable verb with aria-pressed, plus the count (the visible number is hidden by the label).
      aria-label={`Like, ${likes(optimistic.count)}`}
      onClick={() =>
        startTransition(async () => {
          const next = {
            liked: !optimistic.liked,
            count: Math.max(0, optimistic.count + (optimistic.liked ? -1 : 1)),
          };
          setOptimistic(next);
          if (next.liked) feel();
          const result = await (kind === 'reel'
            ? setReelLiked({ reelId: id, liked: next.liked })
            : setPostLiked({ postId: id, liked: next.liked }));
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          setConfirmed(next);
        })
      }
    >
      {content}
    </button>
  );
}

const likes = (n: number) => `${n} ${n === 1 ? 'like' : 'likes'}`;
