'use client';

import Image from 'next/image';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { PlayIcon } from 'lucide-react';
import type { ReelView } from '@carza/db';
import { saveData } from '@/lib/save-data';
import { publicStorageUrl } from '@/lib/storage';

/**
 * A reel in Trending and in the feed: its cover with a play mark and, while it's `playing`, the video
 * itself over the cover, muted. It fills the box it's in, which is positioned and clips it.
 */
export function ReelPreview({
  reel,
  playing,
  sizes,
  priority,
}: {
  reel: Pick<ReelView, 'videoPath' | 'posterPath'>;
  playing: boolean;
  sizes: string;
  priority?: boolean;
}) {
  return (
    <>
      <Image
        src={publicStorageUrl('reels', reel.posterPath)}
        alt=""
        fill
        sizes={sizes}
        priority={priority}
        className="object-cover"
      />
      {playing ? <Playing src={publicStorageUrl('reels', reel.videoPath)} /> : null}
      <span
        aria-hidden
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-black/55 text-white"
      >
        <PlayIcon className="size-4 fill-current" />
      </span>
    </>
  );
}

/** The video: made when it starts to play and gone when it stops, so only what plays is loaded. */
function Playing({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.src = src;
    void el.play().catch(() => undefined);
    return () => {
      // Off the page a video can go on downloading: this is what stops it.
      el.removeAttribute('src');
      el.load();
    };
  }, [src]);
  return (
    <video
      ref={video}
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

/**
 * Whether what's in `box` may play by itself: `share` of it in sight, inside `rootMargin`, for a moment
 * (a quick scroll doesn't start every reel it passes). Never with reduced motion or Data Saver on.
 */
export function useMayPlay(
  box: RefObject<HTMLElement | null>,
  { share = 0, rootMargin }: { share?: number; rootMargin?: string },
) {
  const [may, setMay] = useState(false);
  useEffect(() => {
    if (!box.current || saveData() || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    let timer = 0;
    const watch = new IntersectionObserver(
      (entries) => {
        const now = entries.at(-1);
        window.clearTimeout(timer);
        if (now?.isIntersecting && now.intersectionRatio >= share)
          timer = window.setTimeout(() => setMay(true), 200);
        else setMay(false);
      },
      { rootMargin, threshold: share },
    );
    watch.observe(box.current);
    return () => {
      window.clearTimeout(timer);
      watch.disconnect();
    };
  }, [box, share, rootMargin]);
  return may;
}
