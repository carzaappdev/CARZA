import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowUpRightIcon, MessagesSquareIcon, UsersIcon, WrenchIcon } from 'lucide-react';
import { getFeed } from '@carza/db';
import { EmptyState } from '@/components/feedback/empty-state';
import { FeedList } from '@/components/feed/feed-list';
import { FeedRail } from '@/components/feed/feed-rail';
import { Landing, LOOK_AROUND_HREF } from '@/components/landing/landing';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/server';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { getViewer } from '@/lib/viewer';

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<{ feed?: string | string[] }>;
}) {
  const viewer = await getViewer();
  const params = await searchParams;
  // Logged-out visitors see what Carza is first; "Look around" (?feed=…) opens the feed.
  if (!viewer && params.feed === undefined) return <Landing />;
  if (viewer) {
    // First visit after signing up: run the short setup first.
    const { data: setup } = await (
      await createClient()
    )
      .from('profile_private')
      .select('onboarded_at')
      .eq('user_id', viewer.id)
      .maybeSingle();
    if (setup && !setup.onboarded_at) redirect('/welcome');
  }
  const feed = params.feed === 'following' && viewer ? 'following' : 'for-you';
  const initial = await getFeed(
    await createClient(),
    { feed, before: null, beforeId: null },
    viewer?.id ?? null,
  );

  return (
    <div className="mx-auto flex w-full max-w-[972px] flex-1 justify-center gap-8">
      <div className="w-full max-w-[640px] min-w-0 sm:border-x">
        <h1 className="sr-only">Feed</h1>
        <nav
          aria-label="Feeds"
          className={cn(
            'bg-background/95 sticky top-14 z-30 grid grid-cols-2 backdrop-blur md:top-16',
            // The full experience uses a segmented switch; the launch app keeps underlined tabs.
            FULL_EXPERIENCE ? 'bg-muted mx-3 mt-3 gap-1 rounded-full p-1' : 'border-b',
          )}
        >
          <FeedTab href={viewer ? '/' : LOOK_AROUND_HREF} active={feed === 'for-you'}>
            For you
          </FeedTab>
          <FeedTab
            href={
              (viewer
                ? '/?feed=following'
                : `/sign-in?next=${encodeURIComponent('/?feed=following')}`) as Route
            }
            active={feed === 'following'}
          >
            Following
          </FeedTab>
        </nav>

        {FULL_EXPERIENCE ? (
          <div className="grid grid-cols-2 gap-3 px-3 pt-3">
            <div
              aria-disabled
              className="bg-muted/50 text-muted-foreground flex flex-col gap-0.5 rounded-2xl px-4 py-3"
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <UsersIcon className="size-4" aria-hidden /> Clubs
              </span>
              <span className="text-xs">Not available yet</span>
            </div>
            <Link
              href="/builds"
              className="bg-muted hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-0.5 rounded-2xl px-4 py-3 outline-none focus-visible:ring-[3px]"
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <WrenchIcon className="size-4" aria-hidden /> Builds
                <ArrowUpRightIcon className="ml-auto size-4" aria-hidden />
              </span>
              <span className="text-muted-foreground text-xs">Cars in members’ garages</span>
            </Link>
          </div>
        ) : null}

        {viewer ? null : (
          <div className="flex items-center gap-3 border-b px-4 py-4">
            <p className="text-muted-foreground flex-1 text-[15px]">
              Join Carza to post, follow local car people and RSVP to meets.
            </p>
            <Button asChild size="sm" className="rounded-full">
              <Link href="/sign-up">Join</Link>
            </Button>
          </div>
        )}

        <FeedList
          key={`${feed}:${initial.posts[0]?.id ?? 'empty'}:${initial.posts.length}`}
          feed={feed}
          initial={initial}
          viewer={viewer}
          empty={
            feed === 'following' ? (
              <EmptyState
                Icon={UsersIcon}
                title="Nobody here yet"
                body="Follow people from their profile and their posts will show up here."
                action={
                  <Button asChild variant="outline" className="rounded-full">
                    <Link href="/">See all posts</Link>
                  </Button>
                }
              />
            ) : (
              <EmptyState
                Icon={MessagesSquareIcon}
                title="No posts yet"
                body="Be the first: share your ride, a build update or a question for local car people."
              />
            )
          }
        />
      </div>
      <FeedRail signedIn={viewer !== null} />
    </div>
  );
}

function FeedTab({
  href,
  active,
  children,
}: {
  href: Route;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'focus-visible:ring-ring/50 relative flex items-center justify-center text-[15px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
        FULL_EXPERIENCE ? 'h-10 rounded-full' : 'h-12',
        active
          ? FULL_EXPERIENCE
            ? 'bg-primary text-primary-foreground'
            : 'text-foreground'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
      {active && !FULL_EXPERIENCE ? (
        <span aria-hidden className="bg-primary absolute inset-x-3 bottom-0 h-[3px] rounded-full" />
      ) : null}
    </Link>
  );
}
