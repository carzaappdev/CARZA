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
  const quarter = (left: number, top: number) => {
    let sum = 0;
    for (let y = top; y < top + 4; y++) for (let q = left; q < left + 4; q++) sum += d[(y * 8 + q) * 4]!;
    return Math.round(sum / 16);
  };
  const quarters = [quarter(0, 0), quarter(4, 0), quarter(0, 4), quarter(4, 4)].join(' ');
  return { light: Math.round(light / 64), alpha: Math.round(solid / 64), quarters };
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
