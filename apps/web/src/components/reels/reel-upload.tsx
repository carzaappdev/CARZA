'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { CheckIcon } from 'lucide-react';
import { toast } from 'sonner';
import { fail, stripVideoLocation } from '@carza/shared';
import { createReel } from '@/lib/actions/reels';
import { uploadFile } from '@/lib/upload';
import { prepareVideo, type PreparedVideo } from '@/lib/video';

type Uploaded = { videoPath: string; posterPath: string } | { error: string };
type Upload = { controller: AbortController; done: Promise<Uploaded> };

/**
 * A clip picked for a reel, on the reel page or in the feed's post box. Its length, size and format are
 * checked first, then it uploads straight away, so it's usually up by the time its words are written.
 * Going to another page drops it, unless it's being posted: then it carries on, and a notice says so.
 */
export function useReelUpload() {
  const router = useRouter();
  const notice = useId();
  const upload = useRef<Upload | null>(null);
  // `posting` as a ref: the cleanup below, and a post that outlives the page, can't read state.
  const sending = useRef(false);
  const left = useRef(false);
  const [reading, setReading] = useState(false);
  // Not a transition: one that waits for an upload would hold up every link in the app.
  const [posting, setPosting] = useState(false);
  const [video, setVideo] = useState<PreparedVideo | null>(null);
  /** Share of the clip uploaded, 0 to 1; null when no upload is running or done. */
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => () => (video ? URL.revokeObjectURL(video.previewUrl) : undefined), [video]);
  useEffect(() => {
    left.current = false; // React runs this twice in development
    return () => {
      left.current = true;
      if (sending.current) toast.loading('Posting your video…', { id: notice });
      else upload.current?.controller.abort();
    };
  }, [notice]);

  function start(v: PreparedVideo) {
    const controller = new AbortController();
    const { signal } = controller;
    setProgress(0);
    const done = Promise.all([
      uploadFile('reels', v.poster, v.posterType, { signal }),
      stripVideoLocation(v.file).then((clean) =>
        uploadFile('reels', clean, v.contentType, {
          signal,
          onProgress: (f) => !signal.aborted && setProgress(f),
        }),
      ),
    ]).then(([poster, clip]): Uploaded => {
      if ('error' in clip) return clip;
      if ('error' in poster) return poster;
      if (!signal.aborted) setProgress(1);
      return { videoPath: clip.path, posterPath: poster.path };
    });

    // Closing Carza mid-upload would lose the clip, so ask first. If they close it anyway, the upload is
    // stopped, which asks Storage to drop the half-sent clip (lib/upload.ts).
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    const stop = () => controller.abort();
    window.addEventListener('beforeunload', ask);
    window.addEventListener('pagehide', stop);
    void done.then((result) => {
      window.removeEventListener('beforeunload', ask);
      window.removeEventListener('pagehide', stop);
      // A failed upload starts again when they press Post.
      if ('error' in result && upload.current?.done === done) {
        upload.current = null;
        setProgress(null);
      }
    });
    upload.current = { controller, done };
    return upload.current;
  }

  /** Takes the clip away, and stops it if it's still going up. */
  function clear() {
    upload.current?.controller.abort();
    upload.current = null;
    setVideo(null);
    setProgress(null);
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setReading(true);
    try {
      const next = await prepareVideo(file);
      if (left.current) return URL.revokeObjectURL(next.previewUrl);
      clear();
      setVideo(next);
      start(next);
    } catch (e) {
      toast.error(
        e instanceof Error && e.message.length < 140 ? e.message : 'That video can’t be used.',
      );
    } finally {
      setReading(false);
    }
  }

  /**
   * Posts the clip with these words, once it's up. Answers with the reel, or with null when there is
   * nothing more to do on this page: it wasn't posted, or its member is on another page by now.
   */
  async function post(caption: string, { inFeed = false } = {}) {
    if (!video) return null;
    sending.current = true;
    setPosting(true);
    const { controller, done } = upload.current ?? start(video);
    const files = await done;
    const result =
      'error' in files
        ? fail('INTERNAL', files.error)
        : await createReel(
            {
              ...files,
              width: video.width,
              height: video.height,
              durationSeconds: video.durationSeconds,
              caption,
            },
            !inFeed && !left.current,
          ).catch(() =>
            fail('INTERNAL', 'Couldn’t post your video. Check your connection and try again.'),
          );
    sending.current = false;
    setPosting(false);
    const id = left.current ? notice : undefined;
    if (!result.ok) {
      // Taken away while it was going up: that's what they wanted.
      if (left.current || !controller.signal.aborted) toast.error(result.error.message, { id });
      return null;
    }
    if (!left.current) return result.data;
    const reel = `/reels/${result.data.id}` as Route;
    toast.success('Posted', { id, action: { label: 'View', onClick: () => router.push(reel) } });
    return null;
  }

  return { video, reading, posting, progress, pick, clear, post };
}

/** How far a clip has got, along the bottom of its preview. */
export function UploadProgress({ progress }: { progress: number }) {
  const percent = Math.round(progress * 100);
  return (
    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2.5 text-white">
      <div
        role="progressbar"
        aria-label="Video upload"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 overflow-hidden rounded-full bg-white/30"
      >
        <div
          className="h-full rounded-full bg-white transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-1.5 flex items-center gap-1 text-xs font-medium" aria-live="polite">
        {progress < 1 ? (
          `Uploading ${percent}%`
        ) : (
          <>
            <CheckIcon className="size-3.5" aria-hidden /> Uploaded
          </>
        )}
      </p>
    </div>
  );
}
