import type { ReactNode } from 'react';
import type { ServiceCategorySlug } from '@carza/shared';

// The drawing on each service's tile on the Services page (Mahdy, 2026-12-13: each option needs a
// graphic). Line drawings in the text colour, so they follow the theme. They decorate: the tile's own
// title says what the service is.

/** A point on a circle around the wheel's hub, as path coordinates. */
const onWheel = (radius: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return `${(80 + radius * Math.cos(angle)).toFixed(1)} ${(50 + radius * Math.sin(angle)).toFixed(1)}`;
};

const SOFT = { fill: 'currentColor', fillOpacity: 0.1 } as const;
const SOLID = { fill: 'currentColor', stroke: 'none' } as const;

const ground = <path d="M14 85 H146" strokeOpacity={0.25} />;

const CAR_BODY =
  'M28 74 V64 Q28 58 34 56 L48 44 Q52 40 58 40 H92 Q98 40 102 44 L116 56 H130 Q138 57 138 64 V74 H124 A12 12 0 0 0 100 74 H64 A12 12 0 0 0 40 74 Z';
// The part of that body ahead of the seam below: what a wrap has covered so far.
const CAR_FRONT =
  'M83.2 40 H92 Q98 40 102 44 L116 56 H130 Q138 57 138 64 V74 H124 A12 12 0 0 0 100 74 H71.5 Z';
const WRAP_SEAM = 'M86 32 L68 84';

/** A small hatchback, facing right. `glass` is how dark its windows are. */
function Car({ x = 0, glass = 0 }: { x?: number; glass?: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <path d={CAR_BODY} {...SOFT} />
      <path
        d="M53 46 L44 56 H74 V45 H57 Q54.5 45 53 46 Z M80 45 H92 Q95.5 45 97 46.5 L107 56 H80 Z"
        fill="currentColor"
        fillOpacity={glass}
      />
      <circle cx={52} cy={76} r={8} />
      <circle cx={112} cy={76} r={8} />
      <path d="M118 64 h8" />
      <circle cx={52} cy={76} r={2} {...SOLID} />
      <circle cx={112} cy={76} r={2} {...SOLID} />
    </g>
  );
}

/** A four-pointed sparkle. */
function Sparkle({ x, y, r }: { x: number; y: number; r: number }) {
  const k = r * 0.28;
  return (
    <path
      d={`M${x} ${y - r} Q${x + k} ${y - k} ${x + r} ${y} Q${x + k} ${y + k} ${x} ${y + r} Q${x - k} ${y + k} ${x - r} ${y} Q${x - k} ${y - k} ${x} ${y - r} Z`}
      {...SOLID}
    />
  );
}

const ART: Record<ServiceCategorySlug, ReactNode> = {
  // An eight-tooth cog around (60 50), and a wrench.
  mechanics: (
    <>
      <path
        d="M54.5 27.7 L55.8 20.3 L64.2 20.3 L65.5 27.7 L71.9 30.3 L78 26 L84 32 L79.7 38.1 L82.3 44.5 L89.7 45.8 L89.7 54.2 L82.3 55.5 L79.7 61.9 L84 68 L78 74 L71.9 69.7 L65.5 72.3 L64.2 79.7 L55.8 79.7 L54.5 72.3 L48.1 69.7 L42 74 L36 68 L40.3 61.9 L37.7 55.5 L30.3 54.2 L30.3 45.8 L37.7 44.5 L40.3 38.1 L36 32 L42 26 L48.1 30.3 Z"
        {...SOFT}
      />
      <circle cx={60} cy={50} r={9} />
      <g transform="rotate(42 112 52)">
        <path d="M106 34 a14 14 0 1 0 12 0 v10 a6 6 0 0 1 -12 0 Z" {...SOFT} />
        <path d="M107 60 V88 a5 5 0 0 0 10 0 V60" />
      </g>
    </>
  ),
  // The car, a spray gun and its mist (each dot a stroke too short to be a line).
  'auto-body': (
    <>
      {ground}
      <Car x={10} />
      <g transform="translate(8 2) rotate(24 20 17)">
        <path d="M8 12 h22 v10 h-8 l-2 13 h-8 l2 -13 h-6 Z" {...SOFT} />
        <path d="M13 12 v-7 h11 v7 M30 15 h6 v4 h-6" />
      </g>
      <path
        d="M53 26 h.01 M60 24 h.01 M59 32 h.01 M68 23 h.01 M67 30 h.01 M65 38 h.01 M76 27 h.01 M75 35 h.01"
        strokeWidth={3.4}
      />
    </>
  ),
  // The car, shining.
  detailing: (
    <>
      {ground}
      <Car x={4} />
      <Sparkle x={128} y={24} r={11} />
      <Sparkle x={22} y={30} r={7} />
      <Sparkle x={148} y={46} r={5} />
      <path d="M90 54 l7 -7 M98 54 l5 -5" strokeOpacity={0.6} />
      <circle cx={40} cy={20} r={4} strokeOpacity={0.5} />
      <circle cx={52} cy={12} r={2.5} strokeOpacity={0.5} />
    </>
  ),
  // One wheel, close up: the tire, its tread, the rim and five spokes.
  'tires-wheels': (
    <>
      <circle cx={80} cy={50} r={33} strokeOpacity={0.12} strokeWidth={13} />
      <circle cx={80} cy={50} r={40} />
      <circle cx={80} cy={50} r={26} />
      <circle cx={80} cy={50} r={7} {...SOFT} />
      <path
        d={[-90, -18, 54, 126, 198]
          .map((spoke) => `M${onWheel(7, spoke)} L${onWheel(26, spoke)}`)
          .join(' ')}
      />
      <path
        d={Array.from({ length: 15 }, (_, i) => i * 24)
          .map((tread) => `M${onWheel(30, tread)} L${onWheel(37, tread + 6)}`)
          .join(' ')}
        strokeOpacity={0.45}
      />
    </>
  ),
  // The car with dark glass, its front half wrapped, and the squeegee that lays the film.
  'tint-wraps': (
    <>
      {ground}
      <g transform="translate(4 0)">
        <path d={CAR_FRONT} fill="currentColor" fillOpacity={0.22} stroke="none" />
        <Car glass={0.6} />
        <path d={WRAP_SEAM} strokeDasharray="3 5" strokeOpacity={0.6} />
      </g>
      <g transform="rotate(-20 36 22)">
        <path d="M16 22 h40 v8 h-40 Z" {...SOFT} />
        <path d="M28 22 v-7 a3 3 0 0 1 3 -3 h10 a3 3 0 0 1 3 3 v7" />
      </g>
    </>
  ),
  // A tow truck: its beacon, its boom and its hook.
  towing: (
    <>
      {ground}
      <path d="M92 72 V42 a5 5 0 0 1 5 -5 h18 l17 16 a6 6 0 0 1 2 4.5 V72 Z" {...SOFT} />
      <path d="M100 44 h13 l9 9 h-22 Z M100 37 v-3 a2 2 0 0 1 2 -2 h6 a2 2 0 0 1 2 2 v3" />
      <path d="M22 72 V60 H92 M22 72 H38 M62 72 H98 M122 72 H134" />
      <circle cx={50} cy={75} r={9} />
      <circle cx={110} cy={75} r={9} />
      <circle cx={50} cy={75} r={2} {...SOLID} />
      <circle cx={110} cy={75} r={2} {...SOLID} />
      <path d="M74 60 L34 22 V40 a5 5 0 1 1 -5 5" />
      <path d="M56 60 L52 39" strokeOpacity={0.6} />
    </>
  ),
};

export function ServiceArt({
  service,
  className,
}: {
  service: ServiceCategorySlug;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 160 96"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {ART[service]}
    </svg>
  );
}
