'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { MessageCircleIcon, SendIcon } from 'lucide-react';
import { toast } from 'sonner';
import { formatCount } from '@carza/shared';
import { useAccountPrompt } from '@/components/layout/account-prompt';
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
  // A visitor without an account is asked to join when they like, comment or share (Mahdy, 2026-12-17).
  const [prompt, ask] = useAccountPrompt(`/p/${postId}`);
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
        onVisitor={signedIn ? undefined : () => ask('like posts')}
      />
      {signedIn ? (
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
        aria-haspopup={signedIn ? undefined : 'dialog'}
        aria-label="Share"
        onClick={() => (signedIn ? share(postId) : ask('share posts'))}
      >
        <SendIcon aria-hidden className="size-[18px]" />
      </button>
      {signedIn ? null : prompt}
    </div>
  );
}
