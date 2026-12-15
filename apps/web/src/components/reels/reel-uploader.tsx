'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ClapperboardIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { LIMITS, stripVideoLocation } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { createReel } from '@/lib/actions/reels';
import { uploadFile } from '@/lib/upload';
import { prepareVideo, type PreparedVideo } from '@/lib/video';

type Stage = 'idle' | 'reading' | 'ready' | 'posting';
type Uploaded = { videoPath: string; posterPath: string } | { error: string };

/**
 * Pick a clip, preview it, add a caption, post. Checks length, size and format before uploading, then
 * starts uploading straight away, so the clip is usually up by the time the caption is written.
 */
export function ReelUploader() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<{ controller: AbortController; done: Promise<Uploaded> } | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [video, setVideo] = useState<PreparedVideo | null>(null);
  const [caption, setCaption] = useState('');
  /** Share of the clip uploaded, 0 to 1; null when no upload is running or done. */
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => () => (video ? URL.revokeObjectURL(video.previewUrl) : undefined), [video]);
  useEffect(() => () => upload.current?.controller.abort(), []);

  // Leaving mid-upload would lose the clip, so ask first. If they leave anyway, the upload is stopped,
  // which asks Storage to drop the half-sent clip (lib/upload.ts).
  const uploading = stage === 'posting' || (progress !== null && progress < 1);
  useEffect(() => {
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const leave = () => upload.current?.controller.abort();
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', leave);
    };
  }, [uploading]);

  function startUpload(v: PreparedVideo) {
    upload.current?.controller.abort();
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
    // A failed upload starts again when they press Post.
    void done.then((r) => {
      if ('error' in r && !signal.aborted && upload.current?.done === done) {
        upload.current = null;
        setProgress(null);
      }
    });
    upload.current = { controller, done };
    return upload.current;
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setStage('reading');
    try {
      const next = await prepareVideo(file);
      setVideo(next);
      setStage('ready');
      startUpload(next);
    } catch (e) {
      setStage(video ? 'ready' : 'idle');
      toast.error(
        e instanceof Error && e.message.length < 140 ? e.message : 'That video can’t be used.',
      );
    }
  }

  async function post() {
    if (!video) return;
    setStage('posting');
    const uploaded = await (upload.current ?? startUpload(video)).done;
    if ('error' in uploaded) {
      toast.error(uploaded.error);
      setStage('ready');
      return;
    }
    const result = await createReel({
      ...uploaded,
      width: video.width,
      height: video.height,
      durationSeconds: video.durationSeconds,
      caption: caption.trim(),
    }).catch(() => ({
      ok: false as const,
      error: { message: 'Couldn’t post your reel. Check your connection and try again.' },
    }));
    if (!result.ok) {
      toast.error(result.error.message);
      setStage('ready');
      return;
    }
    upload.current = null;
    toast.success('Your reel is live');
    router.push(`/reels/${result.data.id}` as Route);
  }

  const busy = stage === 'reading' || stage === 'posting';
  const percent = Math.round((progress ?? 0) * 100);

  return (
    <div className="flex flex-col gap-5">
      <input
        ref={input}
        type="file"
        accept={[...LIMITS.videoMimeTypes, '.mp4', '.mov', '.webm'].join(',')}
        hidden
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {video ? (
        <div className="relative mx-auto aspect-[9/16] w-[min(100%,20rem,33.75dvh)] overflow-hidden rounded-2xl bg-black">
          <video
            src={video.previewUrl}
            className="size-full object-contain"
            autoPlay
            muted
            loop
            playsInline
            controls={false}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="focus-visible:ring-ring/50 absolute top-2 right-2 flex h-9 items-center gap-1.5 rounded-full bg-black/70 px-3 text-sm font-medium text-white outline-none focus-visible:ring-[3px]"
          >
            <RefreshCwIcon className="size-4" aria-hidden /> Change
          </button>
          {progress !== null ? (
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
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="bg-muted/60 hover:bg-muted focus-visible:ring-ring/50 mx-auto flex aspect-[9/16] w-[min(100%,20rem,33.75dvh)] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 text-center outline-none focus-visible:ring-[3px]"
        >
          {stage === 'reading' ? (
            <Loader2Icon className="text-muted-foreground size-8 animate-spin" aria-hidden />
          ) : (
            <ClapperboardIcon className="text-muted-foreground size-8" aria-hidden />
          )}
          <span className="font-semibold" aria-live="polite">
            {stage === 'reading' ? 'Getting your video ready…' : 'Choose a video'}
          </span>
          <span className="text-muted-foreground text-sm">
            {stage === 'reading'
              ? 'A long clip can take a moment.'
              : 'Vertical works best. Up to 3 minutes and 1 GB.'}
          </span>
        </button>
      )}
      <p className="text-muted-foreground text-center text-xs">
        Only upload videos you have the right to share, including any music in them.
      </p>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <label htmlFor="caption" className="text-sm font-medium">
            Caption
          </label>
          <span className="text-muted-foreground text-xs tabular-nums" aria-hidden>
            {caption.length}/{LIMITS.reelCaptionMaxLength}
          </span>
        </div>
        <textarea
          id="caption"
          rows={3}
          maxLength={LIMITS.reelCaptionMaxLength}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="What are we looking at? Add #tags and @mention friends."
          className="bg-background focus-visible:ring-ring/50 w-full rounded-lg border px-3 py-2.5 text-[15px] leading-[1.4] outline-none focus-visible:ring-[3px]"
        />
      </div>

      <Button
        type="button"
        size="lg"
        className="h-12 rounded-xl text-base"
        disabled={!video || busy}
        onClick={post}
      >
        {stage === 'posting' ? (
          <>
            <Loader2Icon className="animate-spin" aria-hidden />
            {progress !== null && progress < 1
              ? `Uploading ${percent}%… keep this page open`
              : 'Posting…'}
          </>
        ) : (
          'Post reel'
        )}
      </Button>
    </div>
  );
}
