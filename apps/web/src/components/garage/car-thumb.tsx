import Image from 'next/image';
import { CarFrontIcon } from 'lucide-react';
import type { CoverFrame } from '@carza/shared';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';

/** CSS that shows a photo framed the way its owner chose: focal point, then zoom around it. */
export function coverFrameStyle({ x, y, zoom }: CoverFrame) {
  const at = `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`;
  return { objectPosition: at, transformOrigin: at, transform: `scale(${zoom})` };
}

/** A car's photo, or a placeholder. Pass `frame` on 16:9 covers to honour the owner's framing. */
export function CarThumb({
  path,
  frame,
  className,
}: {
  path: string | null;
  frame?: CoverFrame;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'bg-muted relative grid shrink-0 place-items-center overflow-hidden rounded-lg',
        className,
      )}
    >
      {path ? (
        <Image
          src={publicStorageUrl('post-photos', path)}
          alt=""
          fill
          sizes="220px"
          className="object-cover"
          style={frame ? coverFrameStyle(frame) : undefined}
        />
      ) : (
        <CarFrontIcon className="text-muted-foreground size-1/2" aria-hidden />
      )}
    </span>
  );
}
