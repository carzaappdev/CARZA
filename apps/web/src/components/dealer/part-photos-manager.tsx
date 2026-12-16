'use client';

import type { SellerPhoto } from '@carza/db';
import { LIMITS } from '@carza/shared';
import { sellerPhotoUrl } from '@/components/parts/seller-photo';
import { addPartPhotos, removePartPhoto, reorderPartPhotos } from '@/lib/actions/shop';
import { MediaManager } from './photo-manager';

/**
 * A parts business's own photos of one part it has priced, in its Parts Tools: up to 4, in the order
 * members see them on the part's screen. The first is the cover: the one shown first, and wherever
 * there is room for one. Anyone on the team adds, orders and removes them, as for the price itself.
 */
export function PartPhotosManager({
  dealershipId,
  partId,
  part,
  photos,
}: {
  dealershipId: string;
  partId: number;
  /** "COBB Accessport": what the photos are of. */
  part: string;
  photos: SellerPhoto[];
}) {
  return (
    <MediaManager
      store={{
        to: { bucket: 'part-photos', targetId: dealershipId },
        max: LIMITS.partPhotosMax,
        add: (added) => addPartPhotos({ dealershipId, partId, photos: added }),
        reorder: (photoIds) => reorderPartPhotos({ dealershipId, partId, photoIds }),
        remove: (photoId) => removePartPhoto({ photoId }),
      }}
      items={photos.map((photo) => ({ id: String(photo.id), src: sellerPhotoUrl(photo.path) }))}
      title={part}
      editable
      cover
      words={{
        none: 'No photos yet. Add your own photos of this part: members see them on its screen.',
        noneLocked: 'No photos.',
        order: 'The first photo is the cover.',
        reordered: 'Photo order saved.',
        removing: 'Remove this photo?',
        rights: 'Only upload photos of this part that you took or have the right to use.',
      }}
    />
  );
}
