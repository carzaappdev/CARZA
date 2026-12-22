'use client';

import Image from 'next/image';
import { Arrows, useCarousel } from '@/components/listings/photo-gallery';
import { cn } from '@/lib/utils';

/**
 * A seller's photos of a part, in the picture's place on the part's screen: swiped left and right,
 * with a dot for each, as on the owner's reference screen. It fills the box it is put in and never
 * changes that box's size (the owner, 2026-12-16: "The container for the part image stays the same
 * size"). Each photo is shown whole, whatever its shape: none of the part is cut off.
 */
export function PartGallery({ photos, title }: { photos: string[]; title: string }) {
  const { setTrack, index, go } = useCarousel(photos.length);
  const many = photos.length > 1;
  return (
    <div
      className="group absolute inset-0"
      role="region"
      aria-roledescription="carousel"
      aria-label={`${title} photos`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') go(index - 1);
        if (e.key === 'ArrowRight') go(index + 1);
      }}
    >
      <div
        ref={setTrack}
        className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((src, i) => (
          <div key={src} className="relative h-full w-full shrink-0 snap-center">
            <Image
              src={src}
              alt={`${title}, photo ${i + 1} of ${photos.length}`}
              fill
              sizes="(min-width: 640px) 608px, 100vw"
              priority={i === 0}
              className="object-contain"
            />
          </div>
        ))}
      </div>
      {many ? (
        <>
          <div className="opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
            <Arrows onPrev={() => go(index - 1)} onNext={() => go(index + 1)} />
          </div>
          <span
            aria-hidden
            className="bg-background/80 pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full px-2 py-1.5"
          >
            {photos.map((src, i) => (
              <span
                key={src}
                className={cn(
                  'size-1.5 rounded-full',
                  i === index ? 'bg-foreground' : 'bg-foreground/25',
                )}
              />
            ))}
          </span>
          <span className="sr-only" aria-live="polite">
            Photo {index + 1} of {photos.length}
          </span>
        </>
      ) : null}
    </div>
  );
}
