import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { MessagesSquareIcon, UsersIcon } from 'lucide-react';
import { getFeed, getFollowingIds, getTrending } from '@carza/db';
import { EmptyState } from '@/components/feedback/empty-state';
import { CommunityTop } from '@/components/feed/community-top';
import { Feed } from '@/components/feed/feed-list';
import { FeedMore } from '@/components/feed/feed-more';
import { FeedRail } from '@/components/feed/feed-rail';
import { Landing, LOOK_AROUND_HREF } from '@/components/landing/landing';
import { TabLink, TabRow } from '@/components/layout/tab-row';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth';
import { getDealerDoor } from '@/lib/dealer-door';
import { createClient } from '@/lib/supabase/server';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { getViewer } from '@/lib/viewer';

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<{ feed?: string | string[] }>;
}) {
  const user = await getUser();
  const params = await searchParams;
  // Logged-out visitors see what Carza is first; "Look around" (?feed=…) opens the feed.
  if (!user && params.feed === undefined) return <Landing />;
  const feed = params.feed === 'following' && user ? 'following' : 'for-you';
  const supabase = await createClient();
  // Everything the screen needs, asked for at once: each is a trip to the database, and one after
  // another they add up to the wait after a tap.
  const [viewer, setup, initial, trending, followingIds] = await Promise.all([
    getViewer(),
    user
      ? supabase.from('profile_private').select('onboarded_at').eq('user_id', user.id).maybeSingle()
      : null,
    // With reels in it (Mahdy, 2026-12-22); the launch build has a tab for those.
    getFeed(supabase, { feed, before: null, beforeId: null }, user?.id ?? null, FULL_EXPERIENCE),
    // The full app's extras (Mahdy's design, 2026-12-18). If one fails the feed still shows, without it.
    FULL_EXPERIENCE ? getTrending(supabase).catch(missing('trending')) : [],
    FULL_EXPERIENCE && user ? getFollowingIds(supabase, user.id).catch(missing('follows')) : [],
  ]);
  // First visit after signing up: run the short setup first. Not in a business login: someone at work
  // there came for the feed, and the setup is about them as a member. It waits for their first visit as one.
  if (setup?.data && !setup.data.onboarded_at && !(await getDealerDoor())) redirect('/welcome');

  return (
    <div className="mx-auto flex w-full max-w-[972px] flex-1 justify-center gap-8">
      <div className="w-full max-w-[640px] min-w-0 sm:border-x">
        <h1 className="sr-only">Feed</h1>
        {FULL_EXPERIENCE ? <CommunityTop trending={trending} signedIn={viewer !== null} /> : null}
        <TabRow
          aria-label="Feeds"
          className={cn(
            'bg-background/95 sticky top-14 z-30 border-b backdrop-blur md:top-16',
            // Mahdy's design (2026-12-18): the feeds at their own width, the sliders at the end.
            FULL_EXPERIENCE ? 'mt-3 flex items-center gap-6 px-4' : 'grid grid-cols-2',
          )}
        >
          <FeedTab href={viewer ? '/' : LOOK_AROUND_HREF} active={feed === 'for-you'}>
            {FULL_EXPERIENCE ? 'For You' : 'For you'}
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
          {FULL_EXPERIENCE ? <FeedMore /> : null}
        </TabRow>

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

        <Feed
          feed={feed}
          initial={initial}
          viewer={viewer}
          followingIds={followingIds}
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
      {/* Beside the feed on wide screens only. The posts don't wait for it; its place is kept so they
          don't move when it arrives. */}
      <Suspense fallback={<div aria-hidden className="hidden w-[300px] shrink-0 xl:block" />}>
        <FeedRail signedIn={viewer !== null} />
      </Suspense>
    </div>
  );
}

/** Logs what failed and goes on without it. */
function missing(what: string) {
  return (error: unknown) => {
    console.error(`Feed: couldn't load ${what}`, error);
    return [];
  };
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
    <TabLink
      href={href}
      selected={active}
      className="focus-visible:ring-ring/50 not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground data-selected:text-foreground relative flex h-12 items-center justify-center text-[15px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
    >
      {children}
      <span
        aria-hidden
        className={cn(
          'bg-foreground absolute bottom-0 hidden h-[3px] rounded-full in-data-selected:block',
          FULL_EXPERIENCE ? 'inset-x-0' : 'inset-x-3',
        )}
      />
    </TabLink>
  );
}
