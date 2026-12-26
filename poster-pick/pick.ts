import { prepareVideo, type PreparedVideo } from '../apps/web/src/lib/video';
import { prepareVideo as prepareBefore } from '../poster-look/video-before';

// Temporary. A video is picked from the simulated iPhone's own photo library, as a member does it; the page
// says what Carza's thumbnail code makes of it, before and after the fix (light 0 = black).

const say = (what: Record<string, unknown>) =>
  fetch('/result', { method: 'POST', body: JSON.stringify(what) }).catch(() => undefined);

async function made(prepare: (file: File) => Promise<PreparedVideo>, file: File) {
  const t0 = performance.now();
  const v = await prepare(file);
  const ms = Math.round(performance.now() - t0);
  const b = await createImageBitmap(v.poster);
  URL.revokeObjectURL(v.previewUrl);
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d')!;
  x.drawImage(b, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data;
  let light = 0;
  for (let i = 0; i < d.length; i += 4) light += (d[i]! + d[i + 1]! + d[i + 2]!) / 3 / 64;
  return { light: Math.round(light), poster: `${b.width}x${b.height}`, video: `${v.width}x${v.height}`, seconds: v.durationSeconds, kb: Math.round(v.poster.size / 1024), ms };
}

async function mayNotPlay<T>(go: () => Promise<T>) {
  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  try {
    return await go();
  } finally {
    HTMLMediaElement.prototype.play = play;
  }
}

const input = document.querySelector('input')!;
const button = document.querySelector('button')!;
const state = document.querySelector('p')!;
let picked = 0;
document.addEventListener('visibilitychange', () => void say({ page: document.visibilityState }));
button.addEventListener('click', () => input.click());
input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (!file) return;
  const what = { name: file.name, type: file.type, mb: +(file.size / 1e6).toFixed(2) };
  await say({ picked: what, page: document.visibilityState, focus: document.hasFocus() });
  const tries: [string, () => Promise<unknown>][] = [
    ['now', () => made(prepareVideo, file)],
    ['before', () => made(prepareBefore, file)],
    ['now, again', () => made(prepareVideo, file)],
    ['now, may not play', () => mayNotPlay(() => made(prepareVideo, file))],
  ];
  for (const [way, go] of tries) {
    try {
      await say({ file: file.name, way, got: await go() });
    } catch (e) {
      await say({ file: file.name, way, failed: String(e) });
    }
  }
  input.value = '';
  picked += 1;
  state.textContent = `Looked at ${picked}`;
});
void say({ start: navigator.userAgent });
