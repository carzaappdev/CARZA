'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CalendarDaysIcon } from 'lucide-react';
import { formatRelativeTime } from '@carza/shared';
import type { PostView } from '@carza/db';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FollowButton } from './follow-button';
import { PostActions } from './post-actions';
import { pathOf } from './post-kind';
import { PostMenu } from './post-menu';
import { PostPhotos } from './post-photos';
import { PostVideo } from './post-video';
import { RichText } from './rich-text';
import { UserAvatar } from './user-avatar';

/**
 * One post in a list. The whole card opens the post; the author, buttons and photos sit above that link.
 * `size="lg"` is the post's own page, where the text is bigger and the card isn't a link.
 * `feedLayout` is Community's feed, laid out as in Mahdy's design (2026-12-18): the picture, the name
 * over the time (no place yet, Mahdy's answer) with Follow (`showFollow`) and the menu at the end of
 * that row, and the post under it at full width. A reel there is a post with a video.
 */
export function PostCard({
  post,
  viewerId,
  size = 'md',
  showReplyContext = false,
  connector = false,
  showEvent = true,
  feedLayout = false,
  showFollow = false,
  comments,
  onDeleted,
}: {
  post: PostView;
  viewerId: string | null;
  size?: 'md' | 'lg';
  showReplyContext?: boolean;
  /** Draws a thread line down from the avatar (the parent above a focused post). */
  connector?: boolean;
  /** Shows which event the post was shared to (off on the event's own page). */
  showEvent?: boolean;
  feedLayout?: boolean;
  showFollow?: boolean;
  /** Wraps the comment button of a reel (see PostActions). */
  comments?: (button: ReactNode) => ReactNode;
  onDeleted?: () => void;
}) {
  const profileHref = `/u/${post.author.username}` as Route;
  const kind = post.video ? 'reel' : 'post';
  const lg = size === 'lg';
  const avatar = (className?: string) => (
    <Link href={profileHref} className="relative z-10 rounded-full" tabIndex={-1} aria-hidden>
      <UserAvatar
        name={post.author.display_name}
        path={post.author.avatar_path}
        badge={post.author.badge}
        className={className}
      />
    </Link>
  );
  const name = (className: string) => (
    <Link
      href={profileHref}
      className={cn('relative z-10 font-semibold hover:underline', className)}
    >
      {post.author.display_name}
    </Link>
  );
  const time = (
    <time
      dateTime={post.createdAt}
      className="text-muted-foreground shrink-0"
      suppressHydrationWarning
    >
      {formatRelativeTime(post.createdAt)}
    </time>
  );
  const menu = (
    <PostMenu
      kind={kind}
      id={post.id}
      author={post.author}
      viewerId={viewerId}
      onDeleted={onDeleted}
    />
  );
  const actions = (
    <div className="mt-1">
      <PostActions
        kind={kind}
        id={post.id}
        liked={post.liked}
        likeCount={post.likeCount}
        replyCount={post.replyCount}
        signedIn={viewerId !== null}
        comments={comments}
      />
    </div>
  );
  const open = lg ? null : (
    <Link
      href={pathOf(kind, post.id)}
      className="absolute inset-0"
      aria-label={`Open ${kind} by ${post.author.display_name}`}
    />
  );

  if (feedLayout)
    return (
      <article className="relative px-4 pt-3 pb-2">
        {open}
        <div className="flex items-center gap-3">
          {avatar('size-10')}
          <div className="min-w-0 flex-1 text-[15px] leading-5">
            {name('-my-0.5 inline-block max-w-full truncate py-0.5 align-top')}
            <p className="text-sm">{time}</p>
          </div>
          {showFollow ? <FeedFollow userId={post.author.id} signedIn={viewerId !== null} /> : null}
          {menu}
        </div>
        <PostBody post={post} lg={false} showEvent={showEvent} showReplyContext={false} />
        {actions}
      </article>
    );

  return (
    <article
      className={cn(
        'relative flex gap-3 px-4 pt-4',
        connector ? 'pb-1' : 'pb-2',
        !connector && !lg && 'border-b',
      )}
    >
      {open}
      <div className="flex flex-col items-center">
        {avatar()}
        {connector ? (
          <span aria-hidden className="bg-border mt-2 w-0.5 flex-1 rounded-full" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 items-baseline gap-x-1.5 text-[15px] leading-5">
            {name('-my-0.5 min-w-0 truncate py-0.5')}
            {/* On narrow screens the handle gives way first, then the name; the time always shows. */}
            <span className="text-muted-foreground min-w-0 shrink-[3] truncate">
              @{post.author.username}
            </span>
            <span className="text-muted-foreground shrink-0" aria-hidden>
              ·
            </span>
            {time}
          </div>
          {menu}
        </div>
        <PostBody post={post} lg={lg} showEvent={showEvent} showReplyContext={showReplyContext} />
        {actions}
      </div>
    </article>
  );
}

/** What a post says and shows, under its author: the event it was shared to, its text and photos. */
function PostBody({
  post,
  lg,
  showEvent,
  showReplyContext,
}: {
  post: PostView;
  lg: boolean;
  showEvent: boolean;
  showReplyContext: boolean;
}) {
  return (
    <>
      {post.event && showEvent ? (
        <Link
          href={`/events/${post.event.id}` as Route}
          className="text-muted-foreground hover:text-foreground relative z-10 mt-0.5 inline-flex max-w-full items-center gap-1 text-sm font-medium"
        >
          <CalendarDaysIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{post.event.title}</span>
        </Link>
      ) : null}
      {showReplyContext && post.reelId ? (
        <Link
          href={`/reels/${post.reelId}` as Route}
          className="text-muted-foreground relative z-10 text-sm hover:underline"
        >
          Commented on a reel
        </Link>
      ) : null}
      {showReplyContext && post.replyToId ? (
        <Link
          href={`/p/${post.replyToId}` as Route}
          className="text-muted-foreground relative z-10 text-sm hover:underline"
        >
          Replying to a post
        </Link>
      ) : null}
      {post.body ? (
        <p
          className={cn(
            'mt-0.5 break-words whitespace-pre-wrap',
            lg ? 'text-[17px] leading-6' : 'text-[15px] leading-[1.4]',
          )}
        >
          <RichText text={post.body} />
        </p>
      ) : null}
      <PostPhotos photos={post.photos} priority={lg} />
      {post.video ? <PostVideo video={post.video} /> : null}
    </>
  );
}

/** Community's Follow: a visitor without an account is asked to join (2026-12-17). */
function FeedFollow({ userId, signedIn }: { userId: string; signedIn: boolean }) {
  const [prompt, ask] = useAccountPrompt(LOOK_AROUND_HREF);
  const style = 'relative z-10 h-8 rounded-full px-4';
  if (signedIn)
    return (
      <FollowButton userId={userId} following={false} signedIn size="sm" quiet className={style} />
    );
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className={style}
        aria-haspopup="dialog"
        onClick={() => ask('follow people')}
      >
        Follow
      </Button>
      {prompt}
    </>
  );
}
