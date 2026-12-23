'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { ClapperboardIcon, ImageIcon, Loader2Icon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { PostView } from '@carza/db';
import { LIMITS, type PostPhoto, type ProfileBadge } from '@carza/shared';
import { UploadProgress, useReelUpload } from '@/components/reels/reel-upload';
import { Button } from '@/components/ui/button';
import { createPost } from '@/lib/actions/posts';
import { prepareImage } from '@/lib/images';
import { uploadImage } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { VIDEO_ACCEPT } from '@/lib/video';
import { MentionList, useMentionSuggest } from './mention-suggest';
import { UserAvatar } from './user-avatar';

type Draft = { key: string; previewUrl: string; photo: PostPhoto | null };

/** Write a post or a reply. Photos and videos upload as soon as they're picked, so posting is instant. */
export function Composer({
  viewer,
  replyToId = null,
  eventId = null,
  reelId = null,
  videos = false,
  onPosted,
  placeholder = 'What’s new in your garage?',
  defaultBody = '',
  autoFocus = false,
}: {
  viewer: { displayName: string; avatarPath: string | null; badge: ProfileBadge | null };
  replyToId?: string | null;
  /** Shares the post to this event's page too. */
  eventId?: string | null;
  /** Makes the post a comment on this reel. */
  reelId?: string | null;
  /** Takes a video too, and posts it as a reel. For the feed, which shows reels among the posts. */
  videos?: boolean;
  /** Called with the new post instead of refreshing the page. */
  onPosted?: (post: PostView) => void;
  placeholder?: string;
  /** Starting text, e.g. "#e46 " on a tag page. */
  defaultBody?: string;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState(defaultBody);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pending, startTransition] = useTransition();
  const clip = useReelUpload();
  const mentions = useMentionSuggest();

  const uploading = drafts.some((d) => d.photo === null);
  const busy = pending || clip.reading || clip.posting;
  // A video's words are a reel's caption, which is shorter than a post.
  const limit = clip.video ? LIMITS.reelCaptionMaxLength : LIMITS.postMaxLength;
  const remaining = limit - body.length;
  const canPost =
    !busy &&
    !uploading &&
    remaining >= 0 &&
    (body.trim() !== defaultBody.trim() || drafts.length > 0 || clip.video !== null);

  // Grow with the text instead of scrolling inside a tiny box.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [body]);

  async function addFiles(files: FileList | null) {
    const picked = Array.from(files ?? []).slice(0, LIMITS.postPhotosMax - drafts.length);
    if (files && files.length > picked.length)
      toast.message(`Up to ${LIMITS.postPhotosMax} photos per post.`);
    await Promise.all(
      picked.map(async (file) => {
        const key = crypto.randomUUID();
        try {
          const image = await prepareImage(file);
          setDrafts((d) => [...d, { key, previewUrl: image.previewUrl, photo: null }]);
          const result = await uploadImage('post-photos', image);
          if ('error' in result) throw new Error(result.error);
          setDrafts((d) =>
            d.map((x) =>
              x.key === key
                ? { ...x, photo: { path: result.path, width: image.width, height: image.height } }
                : x,
            ),
          );
        } catch (e) {
          setDrafts((d) => d.filter((x) => x.key !== key));
          toast.error(
            e instanceof Error && e.message.length < 120
              ? e.message
              : 'That photo couldn’t be added.',
          );
        }
      }),
    );
  }

  function pickMention(username: string) {
    const next = mentions.pick(body, username);
    if (!next) return;
    setBody(next.text);
    requestAnimationFrame(() => textarea.current?.setSelectionRange(next.caret, next.caret));
  }

  async function postVideo() {
    const reel = await clip.post(body, { inFeed: true });
    if (!reel) return;
    clip.clear();
    setBody(defaultBody);
    onPosted?.(reel);
  }

  function submit() {
    if (!canPost) return;
    if (clip.video) return void postVideo();
    startTransition(async () => {
      const photos = drafts.flatMap((d) => (d.photo ? [d.photo] : []));
      const result = await createPost({ body, photos, replyToId, eventId, reelId });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      drafts.forEach((d) => URL.revokeObjectURL(d.previewUrl));
      setBody(defaultBody);
      setDrafts([]);
      if (onPosted) return onPosted(result.data);
      toast.success(replyToId ? 'Reply posted' : 'Posted');
      router.refresh();
    });
  }

  return (
    <form
      method="post"
      data-composer
      className="flex gap-3 border-b px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <UserAvatar name={viewer.displayName} path={viewer.avatarPath} badge={viewer.badge} />
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-body`} className="sr-only">
          {replyToId ? 'Your reply' : 'New post'}
        </label>
        <div className="relative">
          <textarea
            id={`${id}-body`}
            ref={textarea}
            value={body}
            readOnly={clip.posting}
            onChange={(e) => {
              setBody(e.target.value);
              mentions.update(e.target.value, e.target.selectionStart);
            }}
            onBlur={() => mentions.close()}
            role="combobox"
            aria-expanded={mentions.open}
            aria-controls={`${id}-mentions`}
            aria-autocomplete="list"
            onKeyDown={(e) => {
              if (mentions.open) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  return mentions.move(e.key === 'ArrowDown' ? 1 : -1);
                }
                const person = mentions.people[mentions.active];
                if ((e.key === 'Enter' || e.key === 'Tab') && person && !e.metaKey && !e.ctrlKey) {
                  e.preventDefault();
                  return pickMention(person.username);
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  return mentions.close();
                }
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
            }}
            placeholder={placeholder}
            rows={1}
            autoFocus={autoFocus}
            maxLength={LIMITS.postMaxLength + 50}
            className="placeholder:text-muted-foreground block max-h-[50vh] min-h-9 w-full resize-none bg-transparent py-1.5 text-[15px] leading-[1.4] outline-none"
          />
          {mentions.open ? (
            <MentionList
              id={`${id}-mentions`}
              people={mentions.people}
              active={mentions.active}
              onPick={pickMention}
            />
          ) : null}
        </div>
        {drafts.length > 0 ? (
          <ul className="-mr-4 mt-2 flex gap-2 overflow-x-auto pr-4 pb-1">
            {drafts.map((d) => (
              <li key={d.key} className="relative shrink-0">
                {/* A local blob preview: next/image can't optimize object URLs. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={d.previewUrl}
                  alt=""
                  className="bg-muted h-40 w-auto rounded-xl border object-cover"
                />
                {d.photo === null ? (
                  <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/30">
                    <Loader2Icon
                      className="size-6 animate-spin text-white"
                      aria-label="Uploading"
                    />
                  </span>
                ) : null}
                <RemoveButton
                  label="Remove photo"
                  onClick={() => {
                    URL.revokeObjectURL(d.previewUrl);
                    setDrafts((all) => all.filter((x) => x.key !== d.key));
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {clip.reading ? (
          <p role="status" className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
            <Loader2Icon className="size-4 animate-spin" aria-hidden /> Getting your video ready…
          </p>
        ) : null}
        {clip.video ? (
          <div className="relative mt-2 w-fit max-w-full overflow-hidden rounded-xl border bg-black">
            <video
              src={clip.video.previewUrl}
              className="max-h-64 w-auto"
              autoPlay
              muted
              loop
              playsInline
            />
            {clip.progress !== null ? <UploadProgress progress={clip.progress} /> : null}
            {/* A clip that's still going up can be stopped, also after Post. */}
            <RemoveButton
              label="Remove video"
              disabled={clip.posting && clip.progress === 1}
              onClick={clip.clear}
            />
          </div>
        ) : null}
        <div className="mt-2 flex items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept={LIMITS.imageMimeTypes.join(',')}
            multiple
            hidden
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground -ml-2.5 rounded-full"
            aria-label="Add photos"
            disabled={drafts.length >= LIMITS.postPhotosMax || clip.video !== null || busy}
            onClick={() => fileInput.current?.click()}
          >
            <ImageIcon className="size-5" />
          </Button>
          {videos ? (
            <>
              <input
                ref={videoInput}
                type="file"
                accept={VIDEO_ACCEPT}
                hidden
                onChange={(e) => {
                  void clip.pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-muted-foreground -ml-2 rounded-full"
                aria-label="Add a video"
                disabled={drafts.length > 0 || clip.video !== null || busy}
                onClick={() => videoInput.current?.click()}
              >
                <ClapperboardIcon className="size-5" />
              </Button>
            </>
          ) : null}
          <span
            aria-live="polite"
            className={cn(
              'ml-auto text-sm tabular-nums',
              remaining < 0 ? 'text-destructive font-medium' : 'text-muted-foreground',
            )}
          >
            {remaining <= 50 ? remaining : null}
          </span>
          <Button type="submit" size="sm" className="rounded-full px-4" disabled={!canPost}>
            {pending || clip.posting ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {replyToId ? 'Reply' : 'Post'}
          </Button>
        </div>
        {/* Said when there is something to upload: the composer itself stays as it was. */}
        {drafts.length > 0 ? (
          <p className="text-muted-foreground mt-1 text-xs">
            Only upload photos you took or have the right to use.
          </p>
        ) : null}
        {clip.video ? (
          <p className="text-muted-foreground mt-1 text-xs">
            {remaining < 0 ? (
              <span role="status" className="text-destructive block">
                With a video, you can write up to {limit} characters.
              </span>
            ) : null}
            Only upload videos you have the right to share, including any music in them.
          </p>
        ) : null}
      </div>
    </form>
  );
}

/** Takes a photo or a video out of the post, from its corner. */
function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="focus-visible:ring-ring/50 absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/70 text-white outline-none focus-visible:ring-[3px]"
    >
      <XIcon className="size-4" aria-hidden />
    </button>
  );
}
