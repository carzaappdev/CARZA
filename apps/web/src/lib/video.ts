import { LIMITS, reelFileProblem } from '@carza/shared';
import { encodeCanvas, type PreparedImage } from '@/lib/images';

/** What a video picker takes. Some phones know a clip by its type, some only by the end of its name. */
export const VIDEO_ACCEPT = [...LIMITS.videoMimeTypes, '.mp4', '.mov', '.webm'].join(',');

/** Longest edge of the poster frame. Phones show it full screen until the video starts. */
const POSTER_EDGE = 1080;
/** How long the phone gets to open the video, and to hand over a picture of it. */
const OPEN_MS = 20_000;
const FRAME_MS = 5_000;
/** If the poster is darker than this on average (0 is black, 255 is white), look further into the video. */
const DARK = 10;
/** Enough of a video from an iPhone's photo library, which has its index at the front, for its first picture. */
const BEGINNING = 8 * 1024 * 1024;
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
function measure(canvas: HTMLCanvasElement) {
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
 * further in where that is dark. False when the phone hands over none, or can't play the video. The video
 * has to have been played: an iPhone loads no picture of it before, and a jump asked for before that never
 * ends (it left every poster made on an iPhone black).
 */
async function drawPoster(video: HTMLVideoElement, context: CanvasRenderingContext2D) {
  const { canvas } = context;
  const drawn = () => {
    if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return false;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    // The first real picture draws solid; one the phone is holding back leaves the canvas clear. It isn't
    // cleared after that, so where a jump fails, the picture from before it stays.
    return measure(canvas).solid > 0;
  };
  if (!(await settled(video, drawn, FRAME_MS))) return false;
  const { duration } = video;
  const start = Math.min(0.5, duration / 2);
  // Back to the start where it is dark all through.
  for (const place of [start, duration / 2, duration * 0.75, start]) {
    video.currentTime = place;
    if (!(await settled(video, drawn, FRAME_MS))) break;
    // The moment a jump ends, the picture can still be the one from before it: draw once more.
    await new Promise((resolve) => setTimeout(resolve, 100));
    drawn();
    if (measure(canvas).light > DARK) break;
  }
  return !video.error;
}

/**
 * The first picture of a video that may not play: an iPhone in low power mode plays none by itself, but
 * Safari can open a video's beginning as a picture. Null in other browsers.
 */
async function firstPicture(file: File, type: string) {
  const image = new Image();
  image.src = URL.createObjectURL(file.slice(0, BEGINNING, type));
  const opened = image.decode().then(
    () => image,
    () => null,
  );
  const late = new Promise<null>((resolve) => setTimeout(resolve, FRAME_MS, null));
  const picture = await Promise.race([opened, late]);
  URL.revokeObjectURL(image.src);
  return picture;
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
  // A short clip would be over before its picture is taken.
  video.loop = true;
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
    if (context && !(await drawPoster(video, context))) {
      // The browser read the file's details but can't decode its picture: the reel wouldn't play here.
      if (video.error) throw new Error(UNREADABLE);
      // Black behind it: a phone that hands over no picture at all still gets its reel up.
      context.fillRect(0, 0, canvas.width, canvas.height);
      const image = await firstPicture(file, contentType);
      if (image) context.drawImage(image, 0, 0, canvas.width, canvas.height);
    }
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
