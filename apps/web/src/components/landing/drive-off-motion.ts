/**
 * Keyframes for the welcome screen's drive-off: both cars accelerate to the vanishing point, their
 * taillight trails stay attached and shrink with them, and the centre line rolls toward the viewer.
 * All coordinates are in the 852×310 scene the artwork was drawn in. Transform + opacity only, so
 * the browser can run it on the compositor.
 */
export const DRIVE_OFF_MS = 1820;
const SAMPLES = 170;

/** One entry per car, in the order the scene renders them (Lamborghini, Porsche). */
const CARS = [
  { dx: 111, dy: -99, delay: 0.055, side: -1 },
  { dx: -78, dy: -70, delay: 0, side: 1 },
] as const;

/** How far each trail strand may sway; the strands nearest the lights barely move. */
const STRAND_SWAY = [0, 2.9, 7.2, 13.3, 23.0];
/** Starting depth of each centre-line dash (negative: not yet over the horizon). */
const DASH_SEEDS = [
  -0.54, -0.43, -0.34, -0.26, -0.17, -0.08, 0.076, 0.116, 0.174, 0.231, 0.317, 0.45,
];
export const DASH_COUNT = DASH_SEEDS.length;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smootherstep = (x: number) => {
  const t = clamp(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

function pose(car: (typeof CARS)[number], t: number) {
  // A short engine-load moment, then ever faster: no easing to a stop before the horizon.
  const u = clamp((t - car.delay) / (1 - car.delay));
  const lead = 0.13;
  const p =
    u < lead
      ? 0.045 * smootherstep(u / lead)
      : 0.045 + 0.955 * Math.pow((u - lead) / (1 - lead), 1.32);
  const sway = car.side * 10 * Math.sin(Math.PI * u) * Math.pow(1 - u, 0.9);
  const gearShift = Math.exp(-Math.pow((u - 0.45) / 0.06, 2));
  const bob = 2.1 * Math.sin(26 * u) * Math.exp(-3.5 * u) - 2.6 * gearShift;
  const rotation =
    car.side * (1.75 * Math.sin(Math.PI * 2.5 * u) * Math.pow(1 - u, 1.15)) +
    car.side * 0.8 * gearShift;
  const scale = 0.015 + 0.985 * Math.pow(1 - p, 1.19);
  const squash =
    1 + 0.032 * Math.sin(Math.PI * clamp(u / 0.17)) * Math.exp(-3 * u) + 0.014 * gearShift;
  return {
    u,
    dx: car.dx * p + sway,
    dy: car.dy * p + bob,
    rotation,
    scale,
    scaleY: scale * squash,
    alpha: 1 - smootherstep((p - 0.885) / 0.115),
  };
}

/** The car and its trail share these frames, which is what keeps the trail attached. */
export function carFrames(carIndex: number): Keyframe[] {
  const car = CARS[carIndex] ?? CARS[0];
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    const p = pose(car, t);
    return {
      offset: t,
      transform: `translate3d(${p.dx.toFixed(3)}px,${p.dy.toFixed(3)}px,0) rotateZ(${p.rotation.toFixed(3)}deg) scale(${p.scale.toFixed(5)},${p.scaleY.toFixed(5)})`,
      opacity: p.alpha.toFixed(3),
    };
  });
}

/** A gentle wave along one strand of a trail, so the light looks wind-swept, not rigid. */
export function strandFrames(carIndex: number, band: number): Keyframe[] {
  const car = CARS[carIndex] ?? CARS[0];
  const depth = band / 4;
  const amplitude = STRAND_SWAY[band] ?? 0;
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    const u = pose(car, t).u;
    const wind = smootherstep(u / 0.12) * (1 - 0.18 * smootherstep((u - 0.76) / 0.24));
    const phase = 2 * Math.PI * (2.7 * u - 0.19 * band + 0.105 * carIndex);
    const x =
      (carIndex === 0 ? -1 : 1) *
      amplitude *
      wind *
      (0.72 * Math.sin(phase) + 0.28 * Math.sin(phase * 1.8 + 0.45));
    const y = depth * 5.3 * wind * Math.sin(2 * Math.PI * (1.7 * u - 0.12 * band + 0.1 * carIndex));
    const stretch = 1 + depth * 0.048 * wind * Math.sin(2 * Math.PI * (1.8 * u - 0.13 * band));
    const skew = depth * 0.75 * wind * Math.sin(2 * Math.PI * (1.45 * u - 0.16 * band));
    const breathe =
      1 - depth * 0.16 * wind * (0.5 + 0.5 * Math.sin(2 * Math.PI * (4.2 * u - 0.27 * band)));
    return {
      offset: t,
      transform: `translate3d(${x.toFixed(3)}px,${y.toFixed(3)}px,0) skewX(${skew.toFixed(3)}deg) scaleY(${stretch.toFixed(5)})`,
      opacity: breathe.toFixed(4),
    };
  });
}

/** Every centre-line dash moves: each rises at the horizon and sweeps down, growing as it comes. */
export function dashFrames(): Keyframe[][] {
  const frames: Keyframe[][] = DASH_SEEDS.map(() => []);
  for (let j = 0; j <= SAMPLES; j++) {
    const t = j / SAMPLES;
    const travel = 1.42 * (0.09 * t + 0.91 * Math.pow(t, 1.52));
    const dashes = DASH_SEEDS.map((seed) => {
      const raw = seed + travel;
      const depth = raw < 0 ? -1 : raw % 1;
      const d = Math.max(0, depth);
      return { d, y: 70 + 270 * Math.pow(d, 1.35), visible: depth >= 0 && depth < 0.98 };
    });
    const sorted = dashes.filter((a) => a.visible).sort((a, b) => a.y - b.y);
    dashes.forEach((dash, i) => {
      const { d } = dash;
      const x = 429 - 5 * Math.pow(d, 1.2);
      const width = 1 + 12 * Math.pow(d, 1.2);
      // Cap each dash against the next one so the gaps survive perspective.
      const next = sorted.find((s) => s.y > dash.y + 0.01);
      const gap = next ? next.y - dash.y : Infinity;
      const length = Math.max(1.4, Math.min(1.5 + 66 * Math.pow(d, 1.8), gap * 0.54));
      const fade = Math.min(1, d / 0.045) * Math.min(1, (0.98 - d) / 0.11) * 0.96;
      frames[i]?.push({
        offset: t,
        transform: `translate3d(${(x - 3).toFixed(3)}px,${dash.y.toFixed(3)}px,0) scale(${(width / 6).toFixed(4)},${(length / 24).toFixed(4)})`,
        opacity: (dash.visible ? clamp(fade) : 0).toFixed(4),
      });
    });
  }
  return frames;
}
