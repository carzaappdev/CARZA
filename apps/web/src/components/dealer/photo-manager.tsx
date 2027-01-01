'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition, type ReactNode } from 'react';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ImagePlusIcon,
  PlayIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';
import { LIMITS, photosLeftOut, type ActionResult } from '@carza/shared';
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

/** One thing in the grid: its picture, and whether that picture is a video's. */
type ManagedItem = { id: string; src: string; video?: boolean };
type NewPhoto = { path: string; width: number; height: number };

/** Where a set of photos is kept, and how it is changed. */
type Store = {
  to: Parameters<typeof uploadImage>[0];
  max: number;
  add: (photos: NewPhoto[]) => Promise<ActionResult<null>>;
  reorder: (ids: string[]) => Promise<ActionResult<null>>;
  remove: (id: string) => Promise<ActionResult<null>>;
};

/** What the grid says about its things. */
type Words = {
  /** With nothing in it, to someone who can add, and to someone who can't. */
  none: string;
  noneLocked: string;
  /** After the count: what the order means. */
  order: string;
  reordered: string;
  removing: string;
  /** Under the picker: what may be uploaded. */
  rights: string;
};

/** What one of them is called: "photo 2", "video 3". */
const nameOf = (item: ManagedItem, index: number) =>
  `${item.video ? 'video' : 'photo'} ${index + 1}`;

// A tile can be narrow: two to a row on a small phone, or inside a card. Its buttons have to fit
// across it (`@container` on the tile; four of them at 36px need 168px inside its border). In a
// narrower tile they are 32px, which fits four down to 152px; under that the star goes, and the
// three that are left fit down to 116px. Moving a photo earlier does what the star does.
const icon =
  'bg-background/90 hover:bg-background focus-visible:ring-ring/50 grid size-9 place-items-center rounded-lg border outline-none focus-visible:ring-[3px] disabled:opacity-40 @max-[168px]:size-8';

/**
 * A set of photos, kept in order: add several at once, move them, remove one. Photos are shrunk in the
 * browser, uploaded to their own folder, and saved as one change. With `cover`, the first is the cover
 * and any other can be made it. `children` sit beside "Add photos" (a portfolio's "Add video"): they
 * are told when the grid is busy, and say when they are, so only one change is under way at a time.
 */
export function MediaManager({
  store,
  items,
  title,
  editable,
  words,
  cover = false,
  children,
}: {
  store: Store;
  items: ManagedItem[];
  title: string;
  editable: boolean;
  words: Words;
  cover?: boolean;
  children?: (busy: boolean, setBusy: (busy: boolean) => void) => ReactNode;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const [childBusy, setChildBusy] = useState(false);
  const room = store.max - items.length;
  const busy = pending || uploading !== null || childBusy;

  async function onPick(files: FileList | null) {
    const all = [...(files ?? [])];
    const picked = all.slice(0, Math.max(room, 0));
    if (input.current) input.current.value = '';
    if (!picked.length) return;
    setError(null);
    const saved: NewPhoto[] = [];
    const unreadable: string[] = [];
    let notSent: string[] = [];
    let why: string | null = null;
    for (const [index, file] of picked.entries()) {
      setUploading({ done: index, total: picked.length });
      const image = await prepareImage(file).catch(() => null);
      if (!image) {
        // Not a photo: the others go on without it.
        unreadable.push(file.name);
        continue;
      }
      const uploaded = await uploadImage(store.to, image);
      URL.revokeObjectURL(image.previewUrl);
      if ('error' in uploaded) {
        // The connection, or a limit: it would stop the rest too.
        why = uploaded.error;
        notSent = picked.slice(index).map((f) => f.name);
        break;
      }
      saved.push({ path: uploaded.path, width: image.width, height: image.height });
    }
    // Whatever made it up is kept, as one change: refused, or with no answer at all (the connection
    // dropped, say), none of them are.
    if (saved.length) {
      const result = await store.add(saved).catch(() => null);
      if (!result?.ok) {
        why = result?.error.message ?? 'Couldn’t save those photos. Try again.';
        notSent = picked.map((f) => f.name).filter((name) => !unreadable.includes(name));
      }
    }
    setUploading(null);
    const over = all.length - picked.length;
    setError(photosLeftOut({ unreadable, notSent, why, over, max: store.max }));
    router.refresh();
  }

  function reorder(next: ManagedItem[], done: string) {
    startTransition(async () => {
      const result = await store.reorder(next.map((p) => p.id));
      if (!result.ok) return void toast.error(result.error.message);
      toast.success(done);
      router.refresh();
    });
  }

  const move = (index: number, by: -1 | 1) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(index + by, 0, item);
    reorder(next, words.reordered);
  };

  const makeCover = (index: number) => {
    const item = items[index];
    if (!item) return;
    reorder([item, ...items.filter((p) => p.id !== item.id)], 'Cover photo changed.');
  };

  const remove = (item: ManagedItem) => {
    if (!window.confirm(words.removing)) return;
    startTransition(async () => {
      const result = await store.remove(item.id);
      if (!result.ok) return void toast.error(result.error.message);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {items.length ? (
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item, index) => (
            <li
              key={item.id}
              className="bg-muted @container relative aspect-[4/3] overflow-hidden rounded-xl border"
            >
              <Image
                src={item.src}
                alt={`${title}, ${nameOf(item, index)}`}
                fill
                sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
                className="object-cover"
              />
              {cover && index === 0 ? (
                <span className="bg-foreground text-background absolute top-2 left-2 rounded-full px-2 py-1 text-[10px] leading-none font-bold">
                  Cover
                </span>
              ) : null}
              {item.video ? (
                <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[10px] leading-none font-bold text-white">
                  <PlayIcon className="size-3 fill-current" aria-hidden /> Video
                </span>
              ) : null}
              {editable ? (
                <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1">
                  <span className="flex gap-1">
                    <button
                      type="button"
                      className={icon}
                      disabled={busy || index === 0}
                      aria-label={`Move ${nameOf(item, index)} earlier`}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowLeftIcon className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={icon}
                      disabled={busy || index === items.length - 1}
                      aria-label={`Move ${nameOf(item, index)} later`}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowRightIcon className="size-4" aria-hidden />
                    </button>
                  </span>
                  <span className="flex gap-1">
                    {!cover || index === 0 ? null : (
                      <button
                        type="button"
                        className={`${icon} @max-[152px]:hidden`}
                        disabled={busy}
                        aria-label={`Make ${nameOf(item, index)} the cover`}
                        onClick={() => makeCover(index)}
                      >
                        <StarIcon className="size-4" aria-hidden />
                      </button>
                    )}
                    <button
                      type="button"
                      className={icon}
                      disabled={busy}
                      aria-label={`Remove ${nameOf(item, index)}`}
                      onClick={() => remove(item)}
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
          {editable ? words.none : words.noneLocked}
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
            {children?.(busy, setChildBusy)}
            <p className="text-muted-foreground text-xs">
              {items.length} of {store.max}. {words.order}
              {room > 0 ? null : ' Remove one to add another.'}
            </p>
          </div>
          <p className="text-muted-foreground text-xs">{words.rights}</p>
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        </>
      ) : null}
    </div>
  );
}

/** A car's photos. The first is the cover. */
export function PhotoManager({
  listingId,
  photos,
  title,
  editable,
}: {
  listingId: string;
  photos: { id: string; storage_path: string }[];
  title: string;
  /** False for a sold car, whose photos are part of the record, and for a removed one, which has none. */
  editable: boolean;
}) {
  return (
    <MediaManager
      store={{
        to: { bucket: 'listing-photos', targetId: listingId },
        max: LIMITS.listingPhotosMax,
        add: (added) => addListingPhotos({ listingId, photos: added }),
        reorder: (photoIds) => reorderListingPhotos({ listingId, photoIds }),
        remove: (photoId) => removeListingPhoto({ photoId }),
      }}
      items={photos.map((p) => ({ id: p.id, src: listingPhotoUrl(p.storage_path) }))}
      title={title}
      editable={editable}
      cover
      words={{
        none: 'No photos yet. Cars with photos get far more interest.',
        noneLocked: 'This car has no photos.',
        order: 'The first photo is the cover.',
        reordered: 'Photo order saved.',
        removing: 'Remove this photo?',
        rights: 'Only upload photos you took or have the right to use.',
      }}
    />
  );
}
