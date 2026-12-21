'use client';

import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { PlayIcon, PlusIcon, TrendingUpIcon } from 'lucide-react';
import type { TrendingItem } from '@carza/db';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { UserAvatar } from './user-avatar';

/** The gap between cards (`gap-3`), for working out which card is showing. */
const GAP = 12;

/**
 * The top of Community, from Mahdy's design (2026-12-18): the Trending pill over the top trending
 * posts and videos, and "+" to write a post. The "+" sits on this row rather than in the app's top bar,
 * which keeps its own buttons (Claude's reading). Events had a pill here until it became a tab
 * (2026-12-20: "Remove events from community").
 */
export function CommunityTop({
  trending,
  signedIn,
}: {
  trending: TrendingItem[];
  signedIn: boolean;
}) {
  const [prompt, ask] = useAccountPrompt(LOOK_AROUND_HREF);
  return (
    <div className="pt-3">
      <div className="flex items-center gap-2 px-4">
        {/* A label for the cards under it, not a link: what it names is the row itself. */}
        {trending.length ? (
          <span className="bg-foreground text-background inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold">
            <TrendingUpIcon className="size-4" aria-hidden /> Trending
          </span>
        ) : null}
        <button
          type="button"
          aria-label="Write a post"
          aria-haspopup={signedIn ? undefined : 'dialog'}
          onClick={() => {
            if (!signedIn) return ask('post');
            const box = document.querySelector<HTMLTextAreaElement>('[data-composer] textarea');
            box?.scrollIntoView({ block: 'center' });
            box?.focus({ preventScroll: true });
          }}
          className="hover:bg-accent focus-visible:ring-ring/50 ml-auto grid size-9 place-items-center rounded-[10px] border-2 border-current outline-none focus-visible:ring-[3px]"
        >
          <PlusIcon className="size-5" aria-hidden />
        </button>
      </div>
      {trending.length ? <Trending items={trending} /> : null}
      {prompt}
    </div>
  );
}

/**
 * The top 20 trending posts and videos (Mahdy, 2026-12-21), big cards to swipe through with the next
 * peeking in at the side and a dot for each. The video in the middle plays, muted, while the row is
 * on screen; with reduced motion it shows its cover and a play mark instead.
 */
function Trending({ items }: { items: TrendingItem[] }) {
  const [at, setAt] = useState(0);
  const [inView, setInView] = useState(false);
  const section = useRef<HTMLElement>(null);
  const strip = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const row = section.current;
    if (!row) return;
    const watch = new IntersectionObserver(
      ([entry]) => setInView(!!entry && entry.intersectionRatio >= 0.5),
      { threshold: [0, 0.5, 1] },
    );
    watch.observe(row);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    strip.current?.querySelectorAll('video').forEach((video) => {
      if (inView && !still && Number(video.dataset.index) === at)
        void video.play().catch(() => undefined);
      else video.pause();
    });
  }, [at, inView]);

  return (
    <section ref={section} aria-label="Trending" className="pt-3">
      <ul
        ref={strip}
        onScroll={(e) => {
          const row = e.currentTarget;
          const card = row.firstElementChild;
          if (card instanceof HTMLElement)
            setAt(Math.round(row.scrollLeft / (card.offsetWidth + GAP)));
        }}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-[11%] [scrollbar-width:none]"
      >
        {items.map((item, i) => (
          <li
            key={`${item.kind}-${idOf(item)}`}
            className="w-full max-w-[420px] shrink-0 snap-center"
          >
            <Card item={item} index={i} />
          </li>
        ))}
      </ul>
      {items.length > 1 ? (
        <div aria-hidden className="flex justify-center gap-1.5 pt-3">
          {items.map((item, i) => (
            <span
              key={`${item.kind}-${idOf(item)}`}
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

const idOf = (item: TrendingItem) => (item.kind === 'post' ? item.post.id : item.reel.id);

const FRAME =
  'focus-visible:ring-ring/50 relative block aspect-[4/5] overflow-hidden rounded-2xl outline-none focus-visible:ring-[3px]';

/** One card: a video's cover (playing when it's the one in the middle), a post's photo, or its words. */
function Card({ item, index }: { item: TrendingItem; index: number }) {
  const author = item.kind === 'post' ? item.post.author : item.reel.author;
  const byline = (
    <span className="absolute inset-x-3 bottom-3 flex items-center gap-2 text-sm font-semibold">
      <UserAvatar
        name={author.display_name}
        path={author.avatar_path}
        badge={author.badge}
        className="size-8"
      />
      <span className="truncate">{author.display_name}</span>
    </span>
  );
  const shade = (
    <span
      aria-hidden
      className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/70 to-transparent"
    />
  );

  if (item.kind === 'reel')
    return (
      <Link
        href={`/reels/${item.reel.id}` as Route}
        aria-label={`Trending: video by ${author.display_name}`}
        className={cn(FRAME, 'bg-muted text-white')}
      >
        <video
          data-index={index}
          src={publicStorageUrl('reels', item.reel.videoPath)}
          poster={publicStorageUrl('reels', item.reel.posterPath)}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden
          className="absolute inset-0 size-full object-cover"
        />
        <span
          aria-hidden
          className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-black/55"
        >
          <PlayIcon className="size-4 fill-current" />
        </span>
        {shade}
        {byline}
      </Link>
    );

  const photo = item.post.photos[0];
  const label = `Trending: post by ${author.display_name}`;
  if (!photo)
    return (
      <Link
        href={`/p/${item.post.id}` as Route}
        aria-label={label}
        className={cn(FRAME, 'bg-foreground text-background')}
      >
        <span className="line-clamp-8 p-5 text-xl leading-snug font-semibold break-words whitespace-pre-line">
          {item.post.body}
        </span>
        {byline}
      </Link>
    );
  return (
    <Link
      href={`/p/${item.post.id}` as Route}
      aria-label={label}
      className={cn(FRAME, 'bg-muted text-white')}
    >
      <Image
        src={publicStorageUrl('post-photos', photo.path)}
        alt=""
        fill
        sizes="(max-width: 640px) 78vw, 420px"
        priority={index === 0}
        className="object-cover"
      />
      {shade}
      {byline}
    </Link>
  );
}
