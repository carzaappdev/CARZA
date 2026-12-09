import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowUpRightIcon, MessagesSquareIcon, UsersIcon, WrenchIcon } from 'lucide-react';
import { getFeed } from '@carza/db';
import { EmptyState } from '@/components/feedback/empty-state';
import { FeedList } from '@/components/feed/feed-list';
import { FeedRail } from '@/components/feed/feed-rail';
import { Landing, LOOK_AROUND_HREF } from '@/components/landing/landing';
import { TabLink, TabRow } from '@/components/layout/tab-row';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth';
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
  const [viewer, setup, initial] = await Promise.all([
    getViewer(),
    user
      ? supabase.from('profile_private').select('onboarded_at').eq('user_id', user.id).maybeSingle()
      : null,
    getFeed(supabase, { feed, before: null, beforeId: null }, user?.id ?? null),
  ]);
  // First visit after signing up: run the short setup first.
  if (setup?.data && !setup.data.onboarded_at) redirect('/welcome');

  return (
    <div className="mx-auto flex w-full max-w-[972px] flex-1 justify-center gap-8">
      <div className="w-full max-w-[640px] min-w-0 sm:border-x">
        <h1 className="sr-only">Feed</h1>
        <TabRow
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
        </TabRow>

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
            {/* Coastal Drive, the driving game from the waitlist: the owner's button artwork, with its
                label baked in. The game is a full-screen page of its own served by a route (/play),
                so this is a plain link; its Exit comes back here. */}
            <a
              href="/play"
              className="focus-visible:ring-ring/50 col-span-2 mx-auto block aspect-[16/3] w-full max-w-[420px] overflow-hidden rounded-full bg-black outline-none focus-visible:ring-[3px]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- one small pre-sized WebP, nothing to optimize */}
              <img
                src="/brand/play-coastal-drive.webp"
                alt="Play Coastal Drive"
                width={1200}
                height={275}
                className="size-full object-cover select-none"
                draggable={false}
              />
            </a>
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
      {/* Beside the feed on wide screens only. The posts don't wait for it; its place is kept so they
          don't move when it arrives. */}
      <Suspense fallback={<div aria-hidden className="hidden w-[300px] shrink-0 xl:block" />}>
        <FeedRail signedIn={viewer !== null} />
      </Suspense>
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
    <TabLink
      href={href}
      selected={active}
      className={cn(
        'focus-visible:ring-ring/50 not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground relative flex items-center justify-center text-[15px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
        // The full experience uses a segmented switch; the launch app keeps underlined tabs.
        FULL_EXPERIENCE
          ? 'data-selected:bg-primary data-selected:text-primary-foreground h-10 rounded-full'
          : 'data-selected:text-foreground h-12',
      )}
    >
      {children}
      {FULL_EXPERIENCE ? null : (
        <span
          aria-hidden
          className="bg-primary absolute inset-x-3 bottom-0 hidden h-[3px] rounded-full in-data-selected:block"
        />
      )}
    </TabLink>
  );
}
