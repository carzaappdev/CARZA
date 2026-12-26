/**
 * The CARZA Ignition motion, from the owner's approved kit (Carza_Ignition_Claude, web/ignition.js,
 * 2026-12-21), kept as the kit draws it: time in milliseconds, geometry in the 393 × 834 design's
 * points. Only two things differ from the kit's file: types, and play() taking its elements and the
 * cap's font instead of finding them by the kit's own class names.
 */

const tau = Math.PI * 2;
export const DURATION = 1450;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
// The press and red sweep stay on the welcome screen. Fade only with the page wipe.
const wipeStart = 955;
const fadeOut = 240;
export const FADE_IN = 350;
export const brandOpacity = (t: number) =>
  t < DURATION
    ? 1 - smooth(clamp((t - wipeStart) / fadeOut))
    : smooth(clamp((t - DURATION) / FADE_IN));
const cubicOut = (x: number) => 1 - (1 - x) ** 3;
const start = tau * 0.375;
const sweep = tau * 0.75;

type Ctx = CanvasRenderingContext2D;
type Ink = (a: number) => string;

// White on black appears heavier. Intersect the mark with four symmetric subpixel offsets in its
// original 734px coordinate system, once per load.
export function paintDarkLogo(c: Ctx, image: CanvasImageSource) {
  const { width: w, height: h } = c.canvas;
  const d = (0.4 * w) / 734;
  c.save();
  c.drawImage(image, 0, 0, w, h);
  c.globalCompositeOperation = 'destination-in';
  for (const [x, y] of [
    [d, 0],
    [-d, 0],
    [0, d],
    [0, -d],
  ] as const)
    c.drawImage(image, x, y, w, h);
  c.restore();
}

const monochrome =
  (dark: boolean): Ink =>
  (a) =>
    'rgba(' + (dark ? '255,255,255' : '0,0,0') + ',' + clamp(a) + ')';
const red = '#d81319';
const brightRed = '#f23934';

// Both the stationary scale and the illuminated graduations use the same angles.
function graduations(c: Ctx, ink: Ink, rev?: number) {
  c.save();
  for (let i = 0; i <= 80; i++) {
    const f = i / 80;
    const major = i % 10 === 0;
    const half = i % 5 === 0;
    if (rev != null && f > rev) break;
    const angle = start + sweep * f;
    const strength =
      rev == null ? (major ? 0.56 : half ? 0.35 : 0.21) : 0.65 + 0.35 * clamp(1 - (rev - f) * 8);
    const inner = major ? 99 : half ? 104 : 108;
    c.beginPath();
    c.moveTo(inner * Math.cos(angle), inner * Math.sin(angle));
    c.lineTo(115 * Math.cos(angle), 115 * Math.sin(angle));
    c.strokeStyle = ink(strength);
    c.lineWidth = major ? 1.95 : half ? 1.35 : 1;
    c.stroke();
  }
  c.restore();
}

/** The dial at rest: seat, lip and the 81 neutral ticks around the button. */
export function rest(
  c: Ctx,
  { x, y, r, dark }: { x: number; y: number; r: number; dark: boolean },
) {
  const ink = monochrome(dark);
  c.save();
  c.translate(x, y);
  c.scale(r / 78, r / 78);
  function shade(dy: number, inner: number, outer: number, stops: [number, string][]) {
    const g = c.createRadialGradient(0, dy, inner, 0, dy, outer);
    for (const [p, color] of stops) g.addColorStop(p, color);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, dy, outer, 0, tau);
    c.fill();
  }
  // Contact shadow, recessed seat and machined lip below the metal button.
  shade(dark ? -3 : 8, 70, 113, [
    [0, ink(0.18)],
    [0.36, ink(dark ? 0.055 : 0.07)],
    [1, ink(0)],
  ]);
  shade(0, 76, 85, [
    [0, '#090909'],
    [0.32, dark ? '#212121' : '#a0a0a0'],
    [0.86, dark ? '#393939' : '#eeeeee'],
    [1, dark ? '#101010' : '#fafafa'],
  ]);
  const lip = c.createLinearGradient(0, -85, 0, 85);
  lip.addColorStop(0, dark ? '#5a5a5a' : '#bababa');
  lip.addColorStop(0.55, dark ? '#222222' : '#e0e0e0');
  lip.addColorStop(1, dark ? '#484848' : '#fff');
  c.beginPath();
  c.arc(0, 0, 85, 0, tau);
  c.strokeStyle = lip;
  c.lineWidth = 1.25;
  c.stroke();
  c.beginPath();
  c.arc(0, 0, 92, 0, tau);
  c.strokeStyle = ink(0.13);
  c.lineWidth = 1;
  c.stroke();
  graduations(c, ink);
  c.restore();
}

/** The red cap with "Tap to" over "START". The metal surround stays fixed; only the cap travels. */
export function face(c: Ctx, { x, y, r, font }: { x: number; y: number; r: number; font: string }) {
  c.save();
  c.translate(x, y);
  c.scale(r / 78, r / 78);
  c.beginPath();
  c.arc(0, 0, 63, 0, tau);
  c.clip();
  function fill(gradient: CanvasGradient, stops: [number, string][]) {
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    c.fillStyle = gradient;
    c.fillRect(-64, -64, 128, 128);
  }
  fill(c.createLinearGradient(-14, -62, 14, 62), [
    [0, '#ff6962'],
    [0.12, brightRed],
    [0.45, red],
    [0.78, '#bd070d'],
    [1, '#940107'],
  ]);
  fill(c.createRadialGradient(0, 0, 46, 0, 0, 63), [
    [0, '#55000000'],
    [0.65, '#58000015'],
    [0.83, '#41000044'],
    [0.93, '#44000099'],
    [1, '#210000e8'],
  ]);
  const edge = c.createLinearGradient(0, -61, 0, 61);
  edge.addColorStop(0, '#ffffffa6');
  edge.addColorStop(0.32, '#ffffff10');
  edge.addColorStop(0.7, '#ffffff00');
  edge.addColorStop(1, '#ff989866');
  c.beginPath();
  c.arc(0, 0, 59.8, 0, tau);
  c.lineWidth = 1.25;
  c.strokeStyle = edge;
  c.stroke();
  c.lineCap = 'round';
  for (const [cy, width, color] of [
    [-41.5, 5.2, '#ff8984'],
    [-42.1, 5, '#770006'],
    [-42.1, 3.2, '#ffd2cc'],
  ] as const) {
    c.beginPath();
    c.moveTo(-8.3, cy);
    c.lineTo(8.3, cy);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#fff';
  c.shadowColor = '#64000688';
  c.shadowOffsetY = 0.85;
  c.font = '700 14px ' + font;
  c.letterSpacing = '.2px';
  c.fillText('Tap to', 0.1, -9);
  c.font = '700 26px ' + font;
  c.letterSpacing = '-.5px';
  c.fillText('START', -0.25, 20);
  c.restore();
}

type PaintOptions = {
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
  dark: boolean;
  image: CanvasImageSource;
};

function paint(c: Ctx, { x, y, r, w, h, dark, image }: PaintOptions, t: number) {
  const phase = (from: number, to: number) => clamp((t - from) / (to - from));
  const paper = dark ? '#000' : '#fff';
  const ink = monochrome(dark);
  // Pick the switch's brighter red against black. The idle scale stays neutral.
  const progress = dark ? brightRed : red;
  const accent: Ink = (a) =>
    progress +
    Math.round(clamp(a) * 255)
      .toString(16)
      .padStart(2, '0');
  const tip = dark ? '#ff514b' : brightRed;
  const scale = r / 78;
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  function disk(radius: number, fill: string | CanvasGradient) {
    c.beginPath();
    c.arc(0, 0, radius, 0, tau);
    c.fillStyle = fill;
    c.fill();
  }
  function arc(radius: number, from: number, to: number, width: number, color: string) {
    c.beginPath();
    c.arc(0, 0, radius, from, to);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function halo(radius: number, spread: number, strength: number) {
    const grad = c.createRadialGradient(0, 0, Math.max(0, radius - spread), 0, 0, radius + spread);
    grad.addColorStop(0, ink(0));
    grad.addColorStop(0.5, ink(strength));
    grad.addColorStop(1, ink(0));
    disk(radius + spread, grad);
  }

  const press = smooth(phase(0, 105)) * (1 - cubicOut(phase(120, 320)));
  const light = smooth(phase(30, 230));
  const appear = cubicOut(phase(65, 390));
  const wipe = phase(wipeStart, DURATION);
  const distance = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) / scale + 10;
  const radius = 84 + (distance - 84) * smooth(wipe);
  if (wipe === 1) {
    disk(distance, paper);
    c.restore();
    return;
  }

  if (!wipe) {
    // Keep the bezel fixed while the spring-loaded central cap seats and returns.
    c.save();
    c.beginPath();
    c.arc(0, 0, 63, 0, tau);
    c.clip();
    disk(65, '#0a0a0a');
    const m = 78 - 3.1 * press;
    c.drawImage(image, -m, -m + press * 1.4, m * 2, m * 2);
    const well = c.createRadialGradient(0, 0, 48, 0, 0, 63);
    well.addColorStop(0, '#0000');
    well.addColorStop(1, 'rgba(0,0,0,' + 0.7 * press + ')');
    disk(64, well);
    c.restore();
    halo(78, 18, (dark ? 0.26 : 0.11) * light);
    arc(63, 0, tau, 1.45, ink(light * 0.8));
    c.save();
    c.lineCap = 'round';
    c.lineWidth = 3.8;
    c.strokeStyle = '#fff';
    c.shadowColor = '#fff';
    c.shadowBlur = 8;
    c.globalAlpha = light;
    c.beginPath();
    c.moveTo(-8.3, -42.1);
    c.lineTo(8.3, -42.1);
    c.stroke();
    c.restore();
    const fill = smooth(phase(830, wipeStart));
    if (fill > 0) {
      c.save();
      c.globalAlpha = fill;
      disk(82, paper);
      c.restore();
      arc(79 + 5 * fill, 0, tau, 2, accent(fill * 0.75));
    }
  }

  // A single sweep from idle to the end of the dial. The tick marks trail the needle.
  if (appear > 0 && wipe < 0.32) {
    const rev = smooth(phase(155, 855));
    const head = start + sweep * rev;
    c.save();
    c.globalAlpha = appear * (1 - smooth(phase(940, 1080)));
    graduations(c, accent, rev);
    if (rev > 0) {
      c.lineCap = 'round';
      arc(92, start, head, 3.4, progress);
      const a = Math.max(start, head - 0.65);
      arc(92, a, head, 4.2, tip);
      c.save();
      c.rotate(head);
      c.shadowColor = accent(0.68);
      c.shadowBlur = 9;
      c.beginPath();
      c.moveTo(88, 0);
      c.lineTo(117, 0);
      c.strokeStyle = tip;
      c.lineWidth = 3.2;
      c.stroke();
      c.translate(92, 0);
      disk(4, tip);
      c.restore();
    }
    c.restore();
  }
  if (wipe > 0) {
    const fade = 1 - smooth(phase(1020, DURATION));
    // A circular iris grows from the physical ring, clearing the way for the form.
    disk(radius, paper);
    halo(radius, 24, fade * (dark ? 0.24 : 0.095));
    arc(radius, 0, tau, 2, accent(0.75 * fade));
    arc(radius * 0.85, 0, tau, 1, accent(0.22 * fade));
    // Fade the upper controls before the expanding arc reaches the wordmark.
    const top = -y / scale;
    const height = h / scale;
    const shade = c.createLinearGradient(0, top + height * 0.28, 0, top + height * 0.36);
    shade.addColorStop(0, paper);
    shade.addColorStop(1, paper + '0');
    c.globalAlpha = smooth(phase(wipeStart, 1100));
    c.fillStyle = shade;
    c.fillRect(-x / scale, top, w / scale, height * 0.36);
  }
  c.restore();
}

/**
 * Plays the press, the red sweep and the iris over `display`, then calls `finish`. Returns a cancel,
 * or nothing when it finished at once (no canvas, or reduced motion). `home` carries the brand's
 * opacity (`--brand-opacity`) and holds the motion's canvas; the cap is the `face` canvas inside
 * START (`button`), whose width sets the dial's.
 */
export function play({
  display,
  home,
  button,
  face: cap,
  dark,
  className,
  finish,
}: {
  display: HTMLElement;
  home: HTMLElement;
  button: HTMLElement;
  face: HTMLCanvasElement;
  dark: boolean;
  className: string;
  finish: () => void;
}) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish();
    return undefined;
  }
  const w = display.clientWidth;
  const h = display.clientHeight;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.className = className;
  canvas.setAttribute('aria-hidden', 'true');
  c.scale(canvas.width / w, canvas.height / h);
  // Center the sweep on the metal cap, independent of the label's hit area.
  const capBox = cap.getBoundingClientRect();
  const screen = display.getBoundingClientRect();
  const options: PaintOptions = {
    w,
    h,
    x: ((capBox.left + capBox.width / 2 - screen.left) * w) / screen.width,
    y: ((capBox.top + capBox.height / 2 - screen.top) * h) / screen.height,
    r: (button.getBoundingClientRect().width * 0.5 * w) / screen.width,
    dark,
    image: cap,
  };
  home.append(canvas);
  const began = performance.now();
  let raf = 0;
  function cancel() {
    cancelAnimationFrame(raf);
    canvas.remove();
    home.style.removeProperty('--brand-opacity');
  }
  function draw(now: number) {
    if (!display.isConnected || !c) return cancel();
    const t = now - began;
    if (t >= DURATION) {
      cancel();
      finish();
      return;
    }
    home.style.setProperty('--brand-opacity', String(brandOpacity(t)));
    c.clearRect(0, 0, w, h);
    paint(c, options, t);
    raf = requestAnimationFrame(draw);
  }
  raf = requestAnimationFrame(draw);
  return cancel;
}
