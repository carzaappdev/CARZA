'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ClapperboardIcon } from 'lucide-react';
import { toast } from 'sonner';
import { LIMITS, portfolioVideoProblem } from '@carza/shared';
import { portfolioPicture, type PortfolioItem } from '@/components/services/portfolio';
import {
  addPortfolioPhotos,
  addPortfolioVideo,
  removePortfolioItem,
  reorderPortfolio,
} from '@/lib/actions/shop';
import { uploadFile } from '@/lib/upload';
import { prepareVideo } from '@/lib/video';
import { MediaManager } from './photo-manager';
import { dealerButton } from './ui';

/**
 * Picks one video for the portfolio: checks its format, size and length in the browser, uploads it
 * with a still picture, and adds it. The button says how far the upload has got.
 */
function AddVideo({ dealershipId, full }: { dealershipId: string; full: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<AbortController | null>(null);
  /** Nothing going on, the clip being opened, or the share of it uploaded so far (0 to 1). */
  const [state, setState] = useState<null | 'reading' | number>(null);

  // Leaving mid-upload would lose the clip, so ask first. If they leave anyway the upload is stopped,
  // which asks Storage to drop the half-sent clip (lib/upload.ts).
  useEffect(() => () => upload.current?.abort(), []);
  useEffect(() => {
    if (state === null) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const leave = () => upload.current?.abort();
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', leave);
    };
  }, [state]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setState('reading');
    try {
      const video = await prepareVideo(file, portfolioVideoProblem);
      URL.revokeObjectURL(video.previewUrl);
      const controller = new AbortController();
      upload.current = controller;
      const { signal } = controller;
      setState(0);
      const [poster, clip] = await Promise.all([
        uploadFile(
          { bucket: 'shop-photos', targetId: dealershipId },
          video.poster,
          video.posterType,
          {
            signal,
          },
        ),
        uploadFile(
          { bucket: 'shop-videos', targetId: dealershipId },
          video.file,
          video.contentType,
          {
            signal,
            onProgress: (fraction) => !signal.aborted && setState(fraction),
          },
        ),
      ]);
      if ('error' in clip) throw new Error(clip.error);
      if ('error' in poster) throw new Error(poster.error);
      const result = await addPortfolioVideo({
        dealershipId,
        videoPath: clip.path,
        posterPath: poster.path,
        width: video.width,
        height: video.height,
        durationSeconds: video.durationSeconds,
      });
      if (!result.ok) throw new Error(result.error.message);
      toast.success('Video added to your portfolio.');
      router.refresh();
    } catch (e) {
      toast.error(
        e instanceof Error && e.message.length < 140 ? e.message : 'That video can’t be used.',
      );
    } finally {
      upload.current = null;
      setState(null);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={[...LIMITS.videoMimeTypes, '.mp4', '.mov', '.webm'].join(',')}
        className="sr-only"
        aria-label="Choose a video to add"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={full || state !== null}
        onClick={() => input.current?.click()}
        className={dealerButton('outline', 'min-h-11 px-4')}
      >
        <ClapperboardIcon className="size-4" aria-hidden />
        <span aria-live="polite">
          {state === null
            ? 'Add video'
            : state === 'reading'
              ? 'Getting your video ready…'
              : `Uploading ${Math.round(state * 100)}%`}
        </span>
      </button>
    </>
  );
}

/**
 * A service shop's portfolio in its Service Tools: photos and videos of its work, in the order members
 * see them on its listing. The owner and admins add, order and remove; staff see it as it is.
 */
export function PortfolioManager({
  dealershipId,
  items,
  shopName,
  editable,
}: {
  dealershipId: string;
  items: PortfolioItem[];
  shopName: string;
  editable: boolean;
}) {
  return (
    <MediaManager
      store={{
        to: { bucket: 'shop-photos', targetId: dealershipId },
        max: LIMITS.shopPortfolioMax,
        add: (photos) => addPortfolioPhotos({ dealershipId, photos }),
        reorder: (itemIds) => reorderPortfolio({ dealershipId, itemIds }),
        remove: (itemId) => removePortfolioItem({ itemId }),
      }}
      items={items.map((item) => ({
        id: item.id,
        src: portfolioPicture(item),
        video: item.kind === 'video',
      }))}
      title={shopName}
      editable={editable}
      words={{
        each: 'item',
        none: 'Nothing here yet. Photos and videos of your work help members choose your shop.',
        noneLocked: 'This shop has not added a portfolio yet.',
        order: 'Members see them on your listing in this order.',
        reordered: 'Portfolio order saved.',
        removing: 'Remove this from your portfolio?',
      }}
    >
      <AddVideo dealershipId={dealershipId} full={items.length >= LIMITS.shopPortfolioMax} />
    </MediaManager>
  );
}
