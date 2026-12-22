'use client';

import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { ClapperboardIcon, PencilIcon, PlayIcon, PlusIcon, TrendingUpIcon } from 'lucide-react';
import type { TrendingItem } from '@carza/db';
import { useAccountPrompt } from '@/components/layout/account-prompt';
import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { UserAvatar } from './user-avatar';

/** The gap between cards (`gap-3`), for working out which card is showing. */
const GAP = 12;

const PLUS =
  'hover:bg-accent focus-visible:ring-ring/50 ml-auto grid size-9 place-items-center rounded-[10px] border-2 border-current outline-none focus-visible:ring-[3px]';

/**
 * The top of Community, from Mahdy's design (2026-12-18): the Trending pill over the top trending
 * posts and videos, and "+" to post. The "+" sits on this row rather than in the app's top bar,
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
        {signedIn ? (
          <NewPostOrReel />
        ) : (
          <button
            type="button"
            aria-label="Create"
            aria-haspopup="dialog"
            onClick={() => ask('post')}
            className={PLUS}
          >
            <PlusIcon className="size-5" aria-hidden />
          </button>
        )}
      </div>
      {trending.length ? <Trending items={trending} /> : null}
      {prompt}
    </div>
  );
}

/**
 * A member's "+" (Mahdy, 2026-12-22: "Need a way to upload reels", and the "+" for where): a post, in
 * the box at the top of the feed, or a reel, which has a page of its own.
 */
function NewPostOrReel() {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger aria-label="Create" className={PLUS}>
        <PlusIcon className="size-5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // No fade as it goes: "Write a post" needs it gone at once (below).
        className="w-52 data-[state=closed]:animate-none!"
        onCloseAutoFocus={(event) => {
          // After "Write a post" focus is in the post box, and stays: it isn't handed back to the "+".
          if (document.activeElement?.closest('[data-composer]')) event.preventDefault();
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            // An iPhone opens its keyboard only for a box focused inside the tap itself. So the menu
            // is taken away here and now, and with it its hold on focus and on the page behind it.
            flushSync(() => setOpen(false));
            const box = document.querySelector<HTMLTextAreaElement>('[data-composer] textarea');
            box?.scrollIntoView({ block: 'center' });
            box?.focus({ preventScroll: true });
          }}
        >
          <PencilIcon /> Write a post
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/reels/new">
            <ClapperboardIcon /> Post a reel
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The top 20 trending posts and videos (Mahdy, 2026-12-21), big cards to swipe through with the next
 * peeking in at the side and a dot for each. The video in the middle plays, muted, while the row is
 * on screen, and is the only one loaded: swiping through costs one video at a time. A play mark marks
 * a video; with reduced motion or Data Saver on, it stays still on its cover.
 */
function Trending({ items }: { items: TrendingItem[] }) {
  const row = useRef<HTMLUListElement>(null);
  // Which card is in the middle, read from the row itself: one swiped before the page's JavaScript
  // had loaded is read where it stands once it has.
  const at = useSyncExternalStore(
    useCallback((changed: () => void) => {
      const list = row.current;
      list?.addEventListener('scroll', changed, { passive: true });
      return () => list?.removeEventListener('scroll', changed);
    }, []),
    () => middleOf(row.current),
    () => 0,
  );
  // Whether the card in the middle may play: the row on screen, and moving pictures welcome.
  const [live, setLive] = useState(false);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    const row = section.current;
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      ?.saveData;
    if (!row || saving || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const watch = new IntersectionObserver(
      ([entry]) => setLive(!!entry && entry.intersectionRatio >= 0.5),
      { threshold: [0, 0.5, 1] },
    );
    watch.observe(row);
    return () => watch.disconnect();
  }, []);

  return (
    <section ref={section} aria-label="Trending" className="pt-3">
      <ul
        ref={row}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-[11%] [scrollbar-width:none]"
      >
        {items.map((item, i) => (
          <li
            key={`${item.kind}-${idOf(item)}`}
            className="w-full max-w-[420px] shrink-0 snap-center"
          >
            <Card item={item} first={i === 0} playing={live && i === at} />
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

/** Which card is in the middle of the row: how far it has been swiped, in cards. */
function middleOf(row: HTMLUListElement | null) {
  const card = row?.firstElementChild;
  return row && card instanceof HTMLElement
    ? Math.round(row.scrollLeft / (card.offsetWidth + GAP))
    : 0;
}

/** What a card says to a screen reader: whose it is, and the start of its words. */
function labelOf(item: TrendingItem) {
  const [kind, author, text] =
    item.kind === 'post'
      ? ['post', item.post.author, item.post.body]
      : ['video', item.reel.author, item.reel.caption];
  const words = text.trim().replace(/\s+/g, ' ');
  const start = words.length > 100 ? `${words.slice(0, 99).trimEnd()}…` : words;
  return `Trending: ${kind} by ${author.display_name}${start ? `: ${start}` : ''}`;
}

const FRAME =
  'focus-visible:ring-ring/50 relative block aspect-[4/5] overflow-hidden rounded-2xl outline-none focus-visible:ring-[3px]';
const SIZES = '(max-width: 640px) 78vw, 420px';

/** One card: a video (playing when it's the one in the middle), a post's photo, or its words. */
function Card({ item, first, playing }: { item: TrendingItem; first: boolean; playing: boolean }) {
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
        aria-label={labelOf(item)}
        className={cn(FRAME, 'bg-muted text-white')}
      >
        <Image
          src={publicStorageUrl('reels', item.reel.posterPath)}
          alt=""
          fill
          sizes={SIZES}
          priority={first}
          className="object-cover"
        />
        {playing ? <Playing src={publicStorageUrl('reels', item.reel.videoPath)} /> : null}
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
  if (!photo)
    return (
      <Link
        href={`/p/${item.post.id}` as Route}
        aria-label={labelOf(item)}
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
      aria-label={labelOf(item)}
      className={cn(FRAME, 'bg-muted text-white')}
    >
      <Image
        src={publicStorageUrl('post-photos', photo.path)}
        alt=""
        fill
        sizes={SIZES}
        priority={first}
        className="object-cover"
      />
      {shade}
      {byline}
    </Link>
  );
}

/** The video in the middle: made when it gets there and gone when it leaves, so only it loads. */
function Playing({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    void video.current?.play().catch(() => undefined);
  }, []);
  return (
    <video
      ref={video}
      src={src}
      muted
      loop
      playsInline
      autoPlay
      disablePictureInPicture
      disableRemotePlayback
      aria-hidden
      className="absolute inset-0 size-full object-cover"
    />
  );
}
