import { prepareVideo } from '../apps/web/src/lib/video';

// Temporary. Runs Carza's own thumbnail code, and other ways to get a picture out of a video, in Safari
// on a simulated iPhone, and says how bright what came out is (0 = black).

const say = (what: Record<string, unknown>) =>
  fetch('/result', { method: 'POST', body: JSON.stringify(what) }).catch(() => undefined);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, sleep(ms).then(() => Promise.reject(new Error(`gave up after ${ms} ms`)))]);

function level(source: CanvasImageSource, fast = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d', fast ? { willReadFrequently: true } : undefined)!;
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

const HIDDEN =
  'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
const SHOWN = 'display:block;width:240px';

function element(file: File, css: string) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.style.cssText = css;
  document.body.append(v);
  v.src = URL.createObjectURL(file);
  return v;
}
function drop(v: HTMLVideoElement) {
  v.pause();
  URL.revokeObjectURL(v.src);
  v.removeAttribute('src');
  v.load();
  v.remove();
}

/** What the video says about itself, ten times a second, and what drawing it gives. */
async function trace(file: File, css: string, fast: boolean, playAt: number) {
  const v = element(file, css);
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const notes: string[] = [];
  for (const e of ['loadedmetadata', 'loadeddata', 'canplay', 'seeking', 'seeked', 'play', 'playing', 'pause', 'suspend', 'stalled', 'waiting', 'error'])
    v.addEventListener(e, () => notes.push(`${at()} ${e}`));
  let last = '';
  let asked = false;
  let sought = false;
  for (let i = 0; i < 80; i++) {
    if (!sought && v.readyState >= 1) {
      sought = true;
      v.currentTime = 0.5;
    }
    if (!asked && at() >= playAt) {
      asked = true;
      v.play().then(
        () => notes.push(`${at()} play() ok`),
        (e: Error) => notes.push(`${at()} play() ${e.name}`),
      );
    }
    const before = at();
    const l = v.readyState >= 2 && !v.seeking ? level(v, fast) : null;
    const took = at() - before;
    const now = `rs${v.readyState}${v.seeking ? ' seeking' : ''}${v.paused ? ' paused' : ''} ${
      l ? `light ${l.light} alpha ${l.alpha}` : 'not drawn'
    }${took > 60 ? ` (${took} ms)` : ''}`;
    if (now !== last) notes.push(`${at()} ct${v.currentTime.toFixed(2)} ${now}`);
    last = now;
    if (l && l.alpha > 0 && i > 25) break;
    await sleep(100);
  }
  drop(v);
  return notes;
}

/** Waits for Safari to say that a frame has been shown, then draws. */
async function onFrame(file: File, css: string) {
  const v = element(file, css);
  const t0 = performance.now();
  try {
    const shown = new Promise<void>((r) => v.requestVideoFrameCallback(() => r()));
    void v.play().catch(() => undefined);
    await within(shown, 12_000);
    const l = level(v);
    return { ...l, ms: Math.round(performance.now() - t0), ct: v.currentTime };
  } finally {
    drop(v);
  }
}

async function bitmap(file: File, css: string) {
  const v = element(file, css);
  const t0 = performance.now();
  try {
    while (v.readyState < 2 && performance.now() - t0 < 6_000) await sleep(50);
    const b = await within(createImageBitmap(v), 8_000);
    return { ...level(b), size: `${b.width}x${b.height}`, ms: Math.round(performance.now() - t0) };
  } finally {
    drop(v);
  }
}

async function run() {
  await say({ start: navigator.userAgent, secure: isSecureContext, codecs: typeof VideoDecoder });
  const clips = (await (await fetch('/clips.json')).json()) as { name: string; type: string }[];
  for (const { name, type } of clips) {
    const blob = await (await fetch(`/clips/${name}`)).blob();
    const file = new File([blob], name, { type });
    await say({ clip: name, mb: +(file.size / 1e6).toFixed(1) });
    const tries: [string, () => Promise<unknown>][] = [
      [
        'Carza today',
        async () => {
          const t0 = performance.now();
          const v = await prepareVideo(file);
          const b = await createImageBitmap(v.poster);
          return { ...level(b), size: `${v.width}x${v.height}`, kb: Math.round(v.poster.size / 1024), ms: Math.round(performance.now() - t0) };
        },
      ],
      ['trace hidden, as Carza', () => trace(file, HIDDEN, true, 1_500)],
      ['trace shown', () => trace(file, SHOWN, true, 1_500)],
      ['trace shown, never played', () => trace(file, SHOWN, false, 1e9)],
      ['frame callback, hidden', () => onFrame(file, HIDDEN)],
      ['frame callback, shown', () => onFrame(file, SHOWN)],
      ['bitmap, hidden', () => bitmap(file, HIDDEN)],
      ['bitmap, shown', () => bitmap(file, SHOWN)],
    ];
    for (const [way, go] of tries) {
      try {
        await say({ clip: name, way, got: await within(go(), 45_000) });
      } catch (e) {
        await say({ clip: name, way, failed: String(e) });
      }
    }
  }
  await say({ done: true });
}
void run();
