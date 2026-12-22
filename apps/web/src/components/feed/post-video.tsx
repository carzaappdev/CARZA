'use client';

import { useRef } from 'react';
import type { PostView } from '@carza/db';
import { ReelPreview, useMayPlay } from '@/components/reels/reel-preview';

/** How tall it gets, as a post's one photo does (PostPhotos). */
const TALLEST = 520;

/**
 * A reel in the feed (Mahdy, 2026-12-22), at its own shape like a photo. The one at the middle of the
 * screen plays, muted, as the one in the middle of Trending does. A tap goes through to the card's own
 * link, which opens it in the reel player.
 */
export function PostVideo({ video }: { video: NonNullable<PostView['video']> }) {
  const box = useRef<HTMLDivElement>(null);
  // A thin band across the middle of the screen, thinner than what's between two reels.
  const playing = useMayPlay(box, { rootMargin: '-49% 0px' });
  return (
    <div
      ref={box}
      className="bg-muted pointer-events-none relative mt-2 overflow-hidden rounded-xl border"
      style={{
        aspectRatio: `${video.width} / ${video.height}`,
        width: `min(100%, ${Math.round((TALLEST * video.width) / video.height)}px)`,
      }}
    >
      <ReelPreview reel={video} playing={playing} sizes="(min-width: 640px) 540px, 90vw" />
    </div>
  );
}
