'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { ArrowLeftIcon, ArrowRightIcon, ImagePlusIcon, StarIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { LIMITS } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { listingPhotoUrl } from '@/components/listings/listing-photo';
import {
  addListingPhotos,
  removeListingPhoto,
  reorderListingPhotos,
} from '@/lib/actions/dealer-inventory';
import { prepareImage } from '@/lib/images';
import { uploadImage } from '@/lib/upload';
import { dealerButton } from './ui';

export type ManagedPhoto = { id: string; storage_path: string };

const icon =
  'bg-background/90 hover:bg-background focus-visible:ring-ring/50 grid size-9 place-items-center rounded-lg border outline-none focus-visible:ring-[3px] disabled:opacity-40';

/**
 * A car's photos: add several at once, put them in order, choose the cover (the first photo), remove
 * one. Photos are shrunk in the browser, uploaded to the listing's own folder, and saved as one change.
 */
export function PhotoManager({
  listingId,
  photos,
  title,
  editable,
}: {
  listingId: string;
  photos: ManagedPhoto[];
  title: string;
  /** False for sold and removed cars: their photos are part of the record. */
  editable: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const room = LIMITS.listingPhotosMax - photos.length;
  const busy = pending || uploading !== null;

  async function onPick(files: FileList | null) {
    const picked = [...(files ?? [])].slice(0, Math.max(room, 0));
    if (input.current) input.current.value = '';
    if (!picked.length) return;
    setError(null);
    setUploading({ done: 0, total: picked.length });
    const saved: { path: string; width: number; height: number }[] = [];
    let failure: string | null = null;
    for (const file of picked) {
      try {
        const image = await prepareImage(file);
        const uploaded = await uploadImage(
          { bucket: 'listing-photos', targetId: listingId },
          image,
        );
        URL.revokeObjectURL(image.previewUrl);
        if ('error' in uploaded) {
          failure = uploaded.error;
          break;
        }
        saved.push({ path: uploaded.path, width: image.width, height: image.height });
        setUploading({ done: saved.length, total: picked.length });
      } catch {
        failure = 'One of those files isn’t a photo we can read.';
        break;
      }
    }
    // Whatever made it up is kept, as one change.
    if (saved.length) {
      const result = await addListingPhotos({ listingId, photos: saved });
      if (!result.ok) failure = result.error.message;
    }
    setUploading(null);
    if (failure) setError(failure);
    router.refresh();
  }

  function reorder(next: ManagedPhoto[], done: string) {
    startTransition(async () => {
      const result = await reorderListingPhotos({ listingId, photoIds: next.map((p) => p.id) });
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(done);
      router.refresh();
    });
  }

  const move = (index: number, by: -1 | 1) => {
    const next = [...photos];
    const [photo] = next.splice(index, 1);
    if (!photo) return;
    next.splice(index + by, 0, photo);
    reorder(next, 'Photo order saved.');
  };

  const makeCover = (index: number) => {
    const photo = photos[index];
    if (!photo) return;
    reorder([photo, ...photos.filter((p) => p.id !== photo.id)], 'Cover photo changed.');
  };

  const remove = (photo: ManagedPhoto) => {
    if (!window.confirm('Remove this photo?')) return;
    startTransition(async () => {
      const result = await removeListingPhoto({ photoId: photo.id });
      if (!result.ok) return void toast.error(result.error.message);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {photos.length ? (
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo, index) => (
            <li
              key={photo.id}
              className="bg-muted relative aspect-[4/3] overflow-hidden rounded-xl border"
            >
              <Image
                src={listingPhotoUrl(photo.storage_path)}
                alt={`${title}, photo ${index + 1}`}
                fill
                sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
                className="object-cover"
              />
              {index === 0 ? (
                <span className="bg-foreground text-background absolute top-2 left-2 rounded-full px-2 py-1 text-[10px] leading-none font-bold">
                  Cover
                </span>
              ) : null}
              {editable ? (
                <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1">
                  <span className="flex gap-1">
                    <button
                      type="button"
                      className={icon}
                      disabled={busy || index === 0}
                      aria-label={`Move photo ${index + 1} earlier`}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowLeftIcon className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={icon}
                      disabled={busy || index === photos.length - 1}
                      aria-label={`Move photo ${index + 1} later`}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowRightIcon className="size-4" aria-hidden />
                    </button>
                  </span>
                  <span className="flex gap-1">
                    {index === 0 ? null : (
                      <button
                        type="button"
                        className={icon}
                        disabled={busy}
                        aria-label={`Make photo ${index + 1} the cover`}
                        onClick={() => makeCover(index)}
                      >
                        <StarIcon className="size-4" aria-hidden />
                      </button>
                    )}
                    <button
                      type="button"
                      className={icon}
                      disabled={busy}
                      aria-label={`Remove photo ${index + 1}`}
                      onClick={() => remove(photo)}
                    >
                      <Trash2Icon className="size-4" aria-hidden />
                    </button>
                  </span>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground bg-muted/40 rounded-2xl border border-dashed px-4 py-8 text-center text-sm">
          {editable
            ? 'No photos yet. Cars with photos get far more interest.'
            : 'This car has no photos.'}
        </p>
      )}
      {editable ? (
        <>
          <input
            ref={input}
            type="file"
            accept={LIMITS.imageMimeTypes.join(',')}
            multiple
            className="sr-only"
            aria-label="Choose photos to add"
            onChange={(e) => void onPick(e.target.files)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || room <= 0}
              onClick={() => input.current?.click()}
              className={dealerButton('outline', 'min-h-11 px-4')}
            >
              <ImagePlusIcon className="size-4" aria-hidden />
              {uploading ? `Uploading ${uploading.done} of ${uploading.total}…` : 'Add photos'}
            </button>
            <p className="text-muted-foreground text-xs">
              {photos.length} of {LIMITS.listingPhotosMax}. The first photo is the cover.
            </p>
          </div>
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        </>
      ) : null}
    </div>
  );
}
