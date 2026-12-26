'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { PlayIcon, XIcon } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { Arrows, useCarousel } from '@/components/listings/photo-gallery';
import { publicStorageUrl } from '@/lib/storage';

/** One piece of a shop's work: a photo, or a video with the still shown until it plays. */
export type PortfolioItem = {
  id: string;
  kind: string;
  storage_path: string;
  poster_path: string | null;
};

/** The picture an item shows: the photo itself, or a video's still. */
export const portfolioPicture = (item: PortfolioItem) =>
  publicStorageUrl('shop-photos', item.poster_path ?? item.storage_path);

/** A video in the viewer. It stops when it is swiped away. */
function Clip({ active, ...video }: { active: boolean } & React.ComponentProps<'video'>) {
  const ref = useRef<HTMLVideoElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    // Only one that has been on screen: the viewer takes a moment to reach the item that was tapped,
    // and pausing its video before then would call off its start.
    if (shown.current && !active) ref.current?.pause();
    shown.current = active;
  }, [active]);
  return <video ref={ref} controls playsInline preload="none" {...video} />;
}

/**
 * A service shop's portfolio on its listing (Mahdy, 2026-12-13): photos and videos of its work, in the
 * shop's own order. A tile opens the item full screen, where the rest can be swiped through; a video
 * plays there, with the phone's own controls. Nothing is downloaded for a video until it is opened.
 */
export function Portfolio({ items, shopName }: { items: PortfolioItem[]; shopName: string }) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  const { setTrack, index, go } = useCarousel(items.length, openAt ?? 0);
  const name = (i: number) =>
    `${items[i]?.kind === 'video' ? 'video' : 'photo'} ${i + 1} of ${items.length}`;

  if (items.length === 0) return null;
  return (
    <section aria-labelledby="portfolio" className="flex flex-col gap-3">
      <h2 id="portfolio" className="font-display text-xl font-bold tracking-tight">
        Portfolio
      </h2>
      <ul className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {items.map((item, i) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setOpenAt(i)}
              aria-label={`Open ${name(i)}`}
              className="bg-muted focus-visible:ring-ring/50 relative block aspect-square w-full overflow-hidden rounded-xl outline-none focus-visible:ring-[3px]"
            >
              <Image
                src={portfolioPicture(item)}
                alt=""
                fill
                sizes="(min-width: 640px) 200px, 33vw"
                className="object-cover"
              />
              {item.kind === 'video' ? (
                <span className="absolute inset-0 grid place-items-center">
                  <span className="grid size-10 place-items-center rounded-full bg-black/60 text-white">
                    <PlayIcon className="size-5 fill-current" aria-hidden />
                  </span>
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>

      <Dialog.Root open={openAt !== null} onOpenChange={(open) => !open && setOpenAt(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/95" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex flex-col outline-none"
            onKeyDown={(e) => {
              // On a video the arrow keys are its own: they move through the clip.
              if (e.target instanceof HTMLVideoElement) return;
              if (e.key === 'ArrowLeft') go(index - 1);
              if (e.key === 'ArrowRight') go(index + 1);
            }}
          >
            <div className="flex items-center justify-between px-4 py-3 text-white">
              <Dialog.Title className="truncate text-sm font-medium">
                {shopName}
                <span className="text-white/60"> · {name(index)}</span>
              </Dialog.Title>
              <Dialog.Close
                className="grid size-11 place-items-center rounded-full outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-white/70"
                aria-label="Close"
              >
                <XIcon className="size-6" />
              </Dialog.Close>
            </div>
            <div className="relative flex-1">
              <div
                ref={setTrack}
                className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {items.map((item, i) => (
                  <div key={item.id} className="relative h-full w-full shrink-0 snap-center">
                    {item.kind === 'video' ? (
                      <Clip
                        active={i === index}
                        src={publicStorageUrl('shop-videos', item.storage_path)}
                        poster={portfolioPicture(item)}
                        // The one that was tapped starts by itself where the phone allows it.
                        autoPlay={i === openAt}
                        aria-label={`${shopName}, ${name(i)}`}
                        className="absolute inset-0 size-full object-contain"
                      />
                    ) : (
                      <Image
                        src={portfolioPicture(item)}
                        alt={`${shopName}, ${name(i)}`}
                        fill
                        sizes="100vw"
                        className="object-contain"
                      />
                    )}
                  </div>
                ))}
              </div>
              {items.length > 1 && (
                <Arrows onPrev={() => go(index - 1)} onNext={() => go(index + 1)} each="item" />
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
