'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ClapperboardIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { LIMITS } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { VIDEO_ACCEPT } from '@/lib/video';
import { UploadProgress, useReelUpload } from './reel-upload';

/** Pick a clip, preview it, add a caption, post. */
export function ReelUploader() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const { video, reading, posting, progress, pick, post } = useReelUpload();
  const [caption, setCaption] = useState('');
  const busy = reading || posting;

  async function submit() {
    const reel = await post(caption);
    if (!reel) return;
    toast.success('Your reel is live');
    router.push(`/reels/${reel.id}` as Route);
  }

  return (
    <div className="flex flex-col gap-5">
      <input
        ref={input}
        type="file"
        accept={VIDEO_ACCEPT}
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
          {progress !== null ? <UploadProgress progress={progress} /> : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="bg-muted/60 hover:bg-muted focus-visible:ring-ring/50 mx-auto flex aspect-[9/16] w-[min(100%,20rem,33.75dvh)] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 text-center outline-none focus-visible:ring-[3px]"
        >
          {reading ? (
            <Loader2Icon className="text-muted-foreground size-8 animate-spin" aria-hidden />
          ) : (
            <ClapperboardIcon className="text-muted-foreground size-8" aria-hidden />
          )}
          <span className="font-semibold" aria-live="polite">
            {reading ? 'Getting your video ready…' : 'Choose a video'}
          </span>
          <span className="text-muted-foreground text-sm">
            {reading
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
          readOnly={posting}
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
        onClick={submit}
      >
        {posting ? (
          <>
            <Loader2Icon className="animate-spin" aria-hidden />
            {progress !== null && progress < 1
              ? `Uploading ${Math.round(progress * 100)}%… keep Carza open`
              : 'Posting…'}
          </>
        ) : (
          'Post reel'
        )}
      </Button>
    </div>
  );
}
