import { prepareVideo, type PreparedVideo } from '../apps/web/src/lib/video';
import { prepareVideo as prepareBefore } from './video-before';

// Temporary. Runs Carza's thumbnail code, before and after the fix, in Safari on a simulated iPhone, and
// says how bright what came out is (0 = black).

const say = (what: Record<string, unknown>) =>
  fetch('/result', { method: 'POST', body: JSON.stringify(what) }).catch(() => undefined);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, sleep(ms).then(() => Promise.reject(new Error(`gave up after ${ms} ms`)))]);

function level(source: CanvasImageSource) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d')!;
  x.drawImage(source, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data;
  let light = 0;
  let solid = 0;
  for (let i = 0; i < d.length; i += 4) {
    light += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    solid += d[i + 3]!;
  }
  return { light: Math.round(light / 64), alpha: Math.round(solid / 64) };
}

async function timed(prepare: (file: File) => Promise<PreparedVideo>, file: File) {
  const t0 = performance.now();
  const v = await prepare(file);
  const ms = Math.round(performance.now() - t0);
  const b = await createImageBitmap(v.poster);
  URL.revokeObjectURL(v.previewUrl);
  return { ...level(b), poster: `${b.width}x${b.height}`, video: `${v.width}x${v.height}`, seconds: v.durationSeconds, kb: Math.round(v.poster.size / 1024), ms };
}

/** As a phone in Low Power Mode does: a video that nobody tapped may not play. */
async function mayNotPlay<T>(go: () => Promise<T>) {
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  try {
    return await go();
  } finally {
    HTMLMediaElement.prototype.play = play;
  }
}

/** Safari can show a video as a picture, in <img>. */
async function picture(blob: Blob) {
  const t0 = performance.now();
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  await image.decode();
  return { ...level(image), size: `${image.naturalWidth}x${image.naturalHeight}`, ms: Math.round(performance.now() - t0) };
}

/** Once a first picture is there: how long each jump takes, and what is drawn after it. */
async function jumps(file: File, paused: boolean) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.append(v);
  v.src = URL.createObjectURL(file);
  const t0 = performance.now();
  void v.play().catch(() => undefined);
  const seen: string[] = [];
  try {
    while (v.readyState < 2 && performance.now() - t0 < 8_000) await sleep(20);
    seen.push(`first picture ${Math.round(performance.now() - t0)} ms at ${v.currentTime.toFixed(2)} light ${level(v).light} alpha ${level(v).alpha}`);
    if (paused) v.pause();
    for (const part of [0.05, 0.25, 0.5, 0.75, 0.1]) {
      const t1 = performance.now();
      v.currentTime = v.duration * part;
      while (v.seeking && performance.now() - t1 < 4_000) await sleep(20);
      const l = level(v);
      seen.push(`to ${(v.duration * part).toFixed(2)}: ${v.seeking ? 'NEVER ENDED' : `${Math.round(performance.now() - t1)} ms`} rs${v.readyState} light ${l.light} alpha ${l.alpha}`);
    }
    return seen;
  } finally {
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
}

async function run() {
  await say({ start: navigator.userAgent });
  const clips = (await (await fetch('/clips.json')).json()) as { name: string; type: string }[];
  for (const { name, type } of clips) {
    const blob = await (await fetch(`/clips/${name}`)).blob();
    const file = new File([blob], name, { type });
    await say({ clip: name, mb: +(file.size / 1e6).toFixed(1) });
    const tries: [string, () => Promise<unknown>][] = [
      ['now', () => timed(prepareVideo, file)],
      ['now, again', () => timed(prepareVideo, file)],
      ['now, may not play', () => mayNotPlay(() => timed(prepareVideo, file))],
      ['before', () => timed(prepareBefore, file)],
      ['jumps, paused', () => jumps(file, true)],
      ['jumps, playing', () => jumps(file, false)],
      ['as a picture', () => picture(file)],
      ['as a picture, named mp4', () => picture(new Blob([blob], { type: 'video/mp4' }))],
      ['as a picture, first 2 MB', () => picture(file.slice(0, 2e6, type))],
      ['as a picture, first 8 MB', () => picture(file.slice(0, 8e6, type))],
    ];
    for (const [way, go] of tries) {
      try {
        await say({ clip: name, way, got: await within(go(), 30_000) });
      } catch (e) {
        await say({ clip: name, way, failed: String(e) });
      }
    }
  }
  await say({ done: true });
}
void run();
