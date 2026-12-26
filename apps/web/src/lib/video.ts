import { LIMITS, reelFileProblem } from '@carza/shared';
import { encodeCanvas, type PreparedImage } from '@/lib/images';

/** What a video picker takes. Some phones know a clip by its type, some only by the end of its name. */
export const VIDEO_ACCEPT = [...LIMITS.videoMimeTypes, '.mp4', '.mov', '.webm'].join(',');

/** Longest edge of the poster frame. Phones show it full screen until the video starts. */
const POSTER_EDGE = 1080;
/** How long the phone gets to open the video, to hand over a first picture, and to go to another place. */
const OPEN_MS = 20_000;
const FRAME_MS = 5_000;
const JUMP_MS = 2_000;
/** A poster darker than this on average (0 is black, 255 is white) is looked for further into the video. */
const DARK = 10;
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

/** What is on the canvas: how solid it is, and how light (both 0 to 255, on average). */
function look(canvas: HTMLCanvasElement) {
  const small = document.createElement('canvas');
  small.width = small.height = 8;
  const context = small.getContext('2d', { willReadFrequently: true });
  let solid = 0;
  let light = 0;
  if (context) {
    context.drawImage(canvas, 0, 0, 8, 8);
    context.getImageData(0, 0, 8, 8).data.forEach((value, i) => {
      if (i % 4 === 3) solid += value / 64;
      else light += value / 64 / 3;
    });
  }
  return { solid, light };
}

/**
 * Draws the poster: the video's picture a little way in, as many phones record a black first frame, or
 * further on where it begins dark. The video has to be playing: an iPhone loads no picture of it before,
 * and a jump asked for by then never ends, which left every poster made on an iPhone black.
 */
async function drawPoster(video: HTMLVideoElement, context: CanvasRenderingContext2D) {
  const { canvas } = context;
  const drawn = () => {
    if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return false;
    // A picture that is really there draws solid; one the phone is holding back leaves the canvas clear.
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return look(canvas).solid > 0;
  };
  if (!(await settled(video, drawn, FRAME_MS))) return;
  video.pause();
  const { duration } = video;
  for (const place of [Math.min(0.5, duration / 2), duration / 4, duration / 2]) {
    video.currentTime = place;
    if (!(await settled(video, drawn, JUMP_MS)) || look(canvas).light > DARK) return;
  }
}

/**
 * Reads a picked video's size and length in the browser and grabs a poster frame, so there is something
 * to show instantly while the video loads. Throws a message to show when the clip can't be used.
 */
export async function prepareVideo(file: File): Promise<PreparedVideo> {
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
    // Muted, to make an iPhone load it. Not waited for: play() only answers once the video is playing,
    // which a phone can refuse (low power mode) or never get to.
    void video.play().catch(() => undefined);
    if (!(await settled(video, () => video.readyState >= video.HAVE_METADATA, OPEN_MS))) {
      throw new Error(
        video.error
          ? UNREADABLE
          : 'This video took too long to open. Try again, or pick a shorter clip.',
      );
    }
    const problem = reelFileProblem({ type: contentType, size: file.size }, video.duration);
    if (problem) throw new Error(problem);
    // Zero dimensions means the browser can read the file but not decode it (e.g. HEVC in Chrome).
    if (!video.videoWidth || !video.videoHeight) throw new Error(UNREADABLE);

    const scale = Math.min(1, POSTER_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (context) {
      await drawPoster(video, context);
      // Black behind it: a phone that won't hand over a picture still gets its reel up.
      context.globalCompositeOperation = 'destination-over';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    // The browser read the file's details but can't decode its picture: the reel wouldn't play here.
    if (video.error) throw new Error(UNREADABLE);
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
