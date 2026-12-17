'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { MessageCircleIcon, SendIcon } from 'lucide-react';
import { toast } from 'sonner';
import { formatCount } from '@carza/shared';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { LikeButton } from './like-button';

/** Round, 44px-tall hit area around a small icon + count. */
export const actionClass =
  'relative z-10 -ml-2 inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2 text-sm text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

async function share(postId: string) {
  const url = `${window.location.origin}/p/${postId}`;
  if (navigator.share) {
    try {
      await navigator.share({ url });
    } catch {
      // Closed the share sheet.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success('Link copied');
  } catch {
    toast.error('Couldn’t copy the link');
  }
}

export function PostActions({
  postId,
  liked,
  likeCount,
  replyCount,
  signedIn,
}: {
  postId: string;
  liked: boolean;
  likeCount: number;
  replyCount: number;
  signedIn: boolean;
}) {
  // In the full app a visitor without an account is asked to join when they like, comment or share
  // (Mahdy, 2026-12-17). The launch app keeps its own ways: sign in to like, read the thread, share.
  const [prompt, ask] = useAccountPrompt(`/p/${postId}`);
  const asks = !signedIn && FULL_EXPERIENCE;
  const replies = (
    <>
      <MessageCircleIcon aria-hidden className="size-[18px]" />
      {replyCount > 0 ? <span className="tabular-nums">{formatCount(replyCount)}</span> : null}
    </>
  );
  const replyLabel = replyCount ? `${replyCount} replies. Reply` : 'Reply';
  return (
    <div className="flex items-center gap-2">
      <LikeButton
        postId={postId}
        liked={liked}
        count={likeCount}
        signedIn={signedIn}
        onVisitor={asks ? () => ask('like posts') : undefined}
      />
      {!asks ? (
        <Link href={`/p/${postId}#reply` as Route} className={actionClass} aria-label={replyLabel}>
          {replies}
        </Link>
      ) : (
        <button
          type="button"
          className={actionClass}
          aria-haspopup="dialog"
          aria-label={replyLabel}
          onClick={() => ask('comment')}
        >
          {replies}
        </button>
      )}
      <button
        type="button"
        className={actionClass}
        aria-haspopup={asks ? 'dialog' : undefined}
        aria-label="Share"
        onClick={() => (asks ? ask('share posts') : share(postId))}
      >
        <SendIcon aria-hidden className="size-[18px]" />
      </button>
      {asks ? prompt : null}
    </div>
  );
}
