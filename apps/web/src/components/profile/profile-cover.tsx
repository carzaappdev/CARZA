import type { ComponentProps, ReactNode } from 'react';
import Image from 'next/image';
import { CarFrontIcon } from 'lucide-react';
import type { CoverFrame } from '@carza/shared';
import { coverFrameStyle } from '@/components/garage/car-thumb';
import { cn } from '@/lib/utils';

/**
 * The banner across the top of a profile: the member's own picture if they have put one up, else (for
 * a Creator) a photo from their lead collection, else the community backdrop. It stays dark in both
 * themes, so its label is always white. `children` are the member's own controls, placed by the caller.
 */
export function ProfileCover({
  creator,
  photoUrl,
  frame,
  pad,
  children,
}: {
  creator: boolean;
  photoUrl: string | null;
  /** How the member's own banner sits in its frame. Left out, the picture is centred. */
  frame?: CoverFrame;
  /** In Settings: makes the banner itself the place to drag and pinch (from `useFramePad`). */
  pad?: Pick<
    ComponentProps<'div'>,
    'ref' | 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'className'
  >;
  children?: ReactNode;
}) {
  const style = frame ? coverFrameStyle(frame) : undefined;
  // While it is being adjusted, the picture mustn't take the drag for itself.
  const photo = cn('size-full object-cover brightness-[.64]', pad && 'pointer-events-none');
  return (
    <div
      {...pad}
      className={cn(
        'relative isolate h-[132px] overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-700 to-neutral-950',
        pad?.className,
      )}
    >
      {photoUrl?.startsWith('blob:') ? (
        // eslint-disable-next-line @next/next/no-img-element -- a picture just picked, still on the device
        <img src={photoUrl} alt="" draggable={false} className={photo} style={style} />
      ) : photoUrl ? (
        <Image
          src={photoUrl}
          alt=""
          fill
          priority
          draggable={false}
          sizes="(min-width: 640px) 608px, 100vw"
          className={photo}
          style={style}
        />
      ) : (
        <CarFrontIcon
          className="absolute inset-0 m-auto size-24 text-white/35"
          strokeWidth={1}
          aria-hidden
        />
      )}
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/45 to-transparent"
      />
      <span className="absolute right-3.5 bottom-3 z-10 text-[9px] font-extrabold tracking-[0.17em] text-white">
        {creator ? 'CARZA / CREATOR' : 'CARZA / COMMUNITY'}
      </span>
      {children}
    </div>
  );
}

/** How the member's own control sits on their banner: a pill in the top right corner. */
export const coverControl =
  'focus-visible:ring-ring/50 absolute top-3 right-3 z-10 flex h-9 items-center gap-1.5 rounded-full bg-black/70 px-3 text-sm font-medium text-white outline-none focus-visible:ring-[3px]';
