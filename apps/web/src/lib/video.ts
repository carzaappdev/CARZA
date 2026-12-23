import { LIMITS, reelFileProblem } from '@carza/shared';
import { encodeCanvas, type PreparedImage } from '@/lib/images';

/** What a video picker takes. Some phones know a clip by its type, some only by the end of its name. */
export const VIDEO_ACCEPT = [...LIMITS.videoMimeTypes, '.mp4', '.mov', '.webm'].join(',');

/** Longest edge of the poster frame. Phones show it full screen until the video starts. */
const POSTER_EDGE = 1080;
/** How long a phone gets on its own, to open the video and then for a frame, before it is nudged. */
const OPEN_ALONE_MS = 3_000;
const FRAME_ALONE_MS = 1_000;
/** How long the phone gets, once nudged, to open the video, and to hand over one picture of it. */
const OPEN_MS = 20_000;
const FRAME_MS = 4_000;
const UNREADABLE = 'This video format won’t play here. Try exporting it as MP4.';

/** The events that can mean a video has got somewhere. */
const PROGRESS = ['loadedmetadata', 'loadeddata', 'canplay', 'seeked', 'timeupdate', 'error'];

export type PreparedVideo = {
  file: File;
  contentType: string;
  previewUrl: string;
  poster: Blob;
  posterType: PreparedImage['contentType'];
  width: number;
  height: number;
  durationSeconds: number;
};

/**
 * True once `ready()` holds; false when the video can't be read, or `ms` have gone by. It looks on the
 * video's events and again every tenth of a second: iPhone Safari doesn't always fire them for a video
 * picked from the library, and waiting on one that never came left the picker spinning for good.
 */
function settled(video: HTMLVideoElement, ready: () => boolean, ms: number) {
  return new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      clearInterval(again);
      clearTimeout(limit);
      for (const type of PROGRESS) video.removeEventListener(type, look);
      resolve(ok);
    };
    // A check that throws counts as "not yet": an error here must not leave the wait hanging.
    const is = () => {
      try {
        return ready();
      } catch {
        return false;
      }
    };
    const look = () => {
      if (is()) finish(true);
      else if (video.error) finish(false);
    };
    const again = setInterval(look, 100);
    const limit = setTimeout(() => finish(is()), ms);
    for (const type of PROGRESS) video.addEventListener(type, look);
    look();
  });
}

/**
 * Waits for `ready()`. A phone that is still sitting on the video after `alone` ms (iPhones load little
 * of one until it plays) gets it played, muted, to make it load. False when that didn't help within `ms`.
 */
async function coaxed(video: HTMLVideoElement, ready: () => boolean, alone: number, ms: number) {
  if (await settled(video, ready, alone)) return true;
  // Not waited for: play() only answers once the video is playing, which is the very thing in doubt.
  // Pausing below settles it either way.
  void video.play().catch(() => undefined);
  const ok = await settled(video, ready, ms);
  video.pause();
  return ok;
}

/** Brings the video to a frame a little way in. False when the phone won't hand one over. */
function frame(video: HTMLVideoElement) {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 4;
  const context = probe.getContext('2d', { willReadFrequently: true });
  // A frame slightly in avoids the black first frame many phones record.
  video.currentTime = Math.min(0.5, video.duration / 2);
  return coaxed(
    video,
    () => {
      if (!context || video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return false;
      // A frame that is really there draws solid; one the phone is holding back leaves the canvas clear.
      context.clearRect(0, 0, 4, 4);
      context.drawImage(video, 0, 0, 4, 4);
      return context.getImageData(0, 0, 4, 4).data.some((value, i) => i % 4 === 3 && value > 0);
    },
    FRAME_ALONE_MS,
    FRAME_MS,
  );
}

/**
 * Reads a picked video's size and length in the browser and grabs a poster frame, so there is something
 * to show instantly while the video loads. Throws a message to show when the clip can't be used:
 * `problemWith` says why not (a reel's rules, unless told otherwise).
 */
export async function prepareVideo(
  file: File,
  problemWith = reelFileProblem,
): Promise<PreparedVideo> {
  // Some Android pickers leave the type empty; fall back to the extension.
  const ext = file.name.split('.').pop()?.toLowerCase();
  const contentType =
    file.type ||
    (
      { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' } as Record<
        string,
        string
      >
    )[ext ?? ''] ||
    '';
  const previewUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  // In the page but out of sight: a phone is surer to open and decode a video that is in the page.
  video.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.append(video);
  try {
    video.src = previewUrl;
    const opened = () => video.readyState >= video.HAVE_METADATA;
    if (!(await coaxed(video, opened, OPEN_ALONE_MS, OPEN_MS))) {
      throw new Error(
        video.error
          ? UNREADABLE
          : 'This video took too long to open. Try again, or pick a shorter clip.',
      );
    }
    const problem = problemWith({ type: contentType, size: file.size }, video.duration);
    if (problem) throw new Error(problem);
    // Zero dimensions means the browser can read the file but not decode it (e.g. HEVC in Chrome).
    if (!video.videoWidth || !video.videoHeight) throw new Error(UNREADABLE);

    const scale = Math.min(1, POSTER_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    // Black until there is a frame to draw: a phone that won't hand one over still gets its reel up.
    context?.fillRect(0, 0, canvas.width, canvas.height);
    if (await frame(video)) context?.drawImage(video, 0, 0, canvas.width, canvas.height);
    // The browser read the file's details but can't decode its picture: the reel wouldn't play here.
    else if (video.error) throw new Error(UNREADABLE);
    const poster = await encodeCanvas(canvas, 0.8).catch(() => {
      throw new Error('Couldn’t make a thumbnail.');
    });
    return {
      file,
      contentType,
      previewUrl,
      poster: poster.blob,
      posterType: poster.contentType,
      width: video.videoWidth,
      height: video.videoHeight,
      durationSeconds: video.duration,
    };
  } catch (e) {
    URL.revokeObjectURL(previewUrl);
    throw e;
  } finally {
    // Let go of the file, so the phone's decoder is free for the preview.
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}
