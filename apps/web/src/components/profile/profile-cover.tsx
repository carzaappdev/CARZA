import Image from 'next/image';
import { CarFrontIcon } from 'lucide-react';
import { publicStorageUrl } from '@/lib/storage';

/**
 * The banner across the top of a profile. A Creator's shows a photo from their lead collection; everyone
 * else gets the community backdrop. It stays dark in both themes, so its label is always white.
 */
export function ProfileCover({
  creator,
  photoPath,
}: {
  creator: boolean;
  photoPath: string | null;
}) {
  return (
    <div className="relative isolate h-[132px] overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-700 to-neutral-950">
      {photoPath ? (
        <Image
          src={publicStorageUrl('post-photos', photoPath)}
          alt=""
          fill
          priority
          sizes="(min-width: 640px) 608px, 100vw"
          className="object-cover brightness-[.64]"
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
    </div>
  );
}
