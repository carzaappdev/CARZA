'use client';

import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { CalendarDaysIcon, PlusIcon, TrendingUpIcon } from 'lucide-react';
import type { PostView } from '@carza/db';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { UserAvatar } from './user-avatar';

const PILL = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold';

/**
 * The top of Community, from Mahdy's design (2026-12-18): the Trending pill over the most-liked recent
 * photo posts, Events beside it (Mahdy's answer the same day), and "+" to write a post. The "+" sits on
 * this row rather than in the app's top bar, which keeps its own buttons (Claude's reading).
 */
export function CommunityTop({ trending, signedIn }: { trending: PostView[]; signedIn: boolean }) {
  const [prompt, ask] = useAccountPrompt(LOOK_AROUND_HREF);
  return (
    <div className="pt-3">
      <div className="flex items-center gap-2 px-4">
        {trending.length ? (
          <h2 id="trending" className={cn(PILL, 'bg-foreground text-background')}>
            <TrendingUpIcon className="size-4" aria-hidden /> Trending
          </h2>
        ) : null}
        <Link
          href="/events"
          className={cn(
            PILL,
            'hover:bg-accent focus-visible:ring-ring/50 border outline-none focus-visible:ring-[3px]',
          )}
        >
          <CalendarDaysIcon className="size-4" aria-hidden /> Events
        </Link>
        <button
          type="button"
          aria-label="Write a post"
          onClick={() => {
            if (!signedIn) return ask('post');
            const box = document.querySelector<HTMLTextAreaElement>('[data-composer] textarea');
            box?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            box?.focus({ preventScroll: true });
          }}
          className="hover:bg-accent focus-visible:ring-ring/50 ml-auto grid size-9 place-items-center rounded-xl border-2 border-current outline-none focus-visible:ring-[3px]"
        >
          <PlusIcon className="size-5" aria-hidden />
        </button>
      </div>
      {trending.length ? <Trending posts={trending} /> : null}
      {prompt}
    </div>
  );
}

/** Photo cards to swipe through, the next ones peeking in at the sides, with a dot for each. */
function Trending({ posts }: { posts: PostView[] }) {
  const [at, setAt] = useState(0);
  return (
    <section aria-labelledby="trending" className="pt-3">
      <ul
        onScroll={(e) => {
          const strip = e.currentTarget;
          const card = strip.firstElementChild;
          if (card instanceof HTMLElement)
            setAt(Math.round(strip.scrollLeft / (card.offsetWidth + 12)));
        }}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-[11%] [scrollbar-width:none]"
      >
        {posts.map((post, i) => {
          const photo = post.photos[0];
          if (!photo) return null;
          return (
            <li key={post.id} className="w-[78%] max-w-[420px] shrink-0 snap-center">
              <Link
                href={`/p/${post.id}` as Route}
                aria-label={`Trending: post by ${post.author.display_name}`}
                className="focus-visible:ring-ring/50 bg-muted relative block aspect-[4/5] overflow-hidden rounded-2xl outline-none focus-visible:ring-[3px]"
              >
                <Image
                  src={publicStorageUrl('post-photos', photo.path)}
                  alt=""
                  fill
                  sizes="(max-width: 640px) 78vw, 420px"
                  priority={i === 0}
                  className="object-cover"
                />
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/70 to-transparent"
                />
                <span className="absolute inset-x-3 bottom-3 flex items-center gap-2 text-sm font-semibold text-white">
                  <UserAvatar
                    name={post.author.display_name}
                    path={post.author.avatar_path}
                    badge={post.author.badge}
                    className="size-8"
                  />
                  <span className="truncate">{post.author.display_name}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {posts.length > 1 ? (
        <div aria-hidden className="flex justify-center gap-1.5 pt-3">
          {posts.map((post, i) => (
            <span
              key={post.id}
              className={cn(
                'size-1.5 rounded-full transition-colors',
                i === at ? 'bg-foreground' : 'bg-foreground/25',
              )}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
