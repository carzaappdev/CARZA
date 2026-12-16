import Image from 'next/image';
import { publicStorageUrl } from '@/lib/storage';
import { cn } from '@/lib/utils';

// Photos an approved parts business added to a part it sells (the owner, 2026-12-16: "photos come
// from the sellers"). They are the seller's own, and belong to the seller's price: where a price
// isn't shown, neither are its photos.

/** Where one of those photos is served from (`part_offer_photos.storage_path`, in `part-photos`). */
export const sellerPhotoUrl = (path: string) => publicStorageUrl('part-photos', path);

/**
 * A seller's first photo of a part, small, next to that seller's name and price. Decoration there:
 * the words beside it say whose it is and of what.
 */
export function SellerPhotoThumb({ path, className }: { path: string; className?: string }) {
  return (
    <span
      className={cn(
        'bg-muted relative block size-14 shrink-0 overflow-hidden rounded-xl border',
        className,
      )}
    >
      <Image src={sellerPhotoUrl(path)} alt="" fill sizes="56px" className="object-cover" />
    </span>
  );
}
