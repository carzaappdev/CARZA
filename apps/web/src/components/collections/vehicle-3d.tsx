'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { BoxIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** The photos; fetching the model; the model on show; or the photos again, after the model failed. */
export type Vehicle3DPhase = 'photos' | 'loading' | 'ready' | 'error';

const FIELD_OF_VIEW = '22deg';

/**
 * The opening view: three-quarters from the front, slightly above. The design team framed the car at
 * 72% of the viewer's own distance, in a stage 1.56 times as wide as it is tall. The viewer sizes a
 * model by the stage's height, so in a taller stage (Carza's photo box on a phone) that distance
 * would push the car past both sides. The distance follows the stage's shape instead, and the car
 * fills the same share of the width in any of them.
 */
function openingOrbit(stage: HTMLElement) {
  const shape = stage.clientWidth / Math.max(stage.clientHeight, 1);
  const distance = Math.min(110, Math.max(55, Math.round((72 * 1.56) / shape)));
  return `-45deg 79.6deg ${distance}%`;
}

/**
 * Whether this device can draw 3D at all. Asked first, because the viewer doesn't say: without it,
 * it reports the model loaded and shows an empty stage.
 */
function canDraw3d() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
/** A model that hasn't arrived by now isn't going to: the photos come back. */
const GIVE_UP_AFTER_MS = 30_000;

type Viewer = HTMLElement & {
  cameraOrbit: string;
  fieldOfView: string;
  jumpCameraToGoal(): void;
};

const STATUS: Record<Vehicle3DPhase, string> = {
  photos: 'Interactive view',
  loading: 'Loading 3D…',
  ready: 'Drag to rotate',
  error: '3D unavailable. Photos shown.',
};
const SWITCH: Record<Vehicle3DPhase, string> = {
  photos: 'View in 3D',
  loading: 'Cancel',
  ready: 'Photos',
  error: 'Retry 3D',
};

/**
 * A vehicle's photos with its 3D model one tap away: drag to turn it all the way round, pinch (or
 * scroll) to zoom, and back to the photos whenever. The photos always come first. Neither the viewer's
 * code nor the model's file is fetched until someone asks for 3D, and if either fails the photos are
 * simply still there.
 *
 * `src` is where the model is asked for. The server only names it for a model this viewer may have, and
 * checks again when it is asked. `phase` is held by the caller, so that choosing a photo can put the
 * model away.
 */
export function Vehicle3D({
  title,
  src,
  phase,
  onPhase,
  children,
}: {
  title: string;
  src: string;
  phase: Vehicle3DPhase;
  onPhase: (phase: Vehicle3DPhase) => void;
  /** The photo viewer. The model takes exactly its place, so nothing on the page moves. */
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  // How many times the model has failed to arrive. The viewer remembers a file that failed by its
  // address and would fail it again without asking, so each new try asks under a new one.
  const failures = useRef(0);
  const active = phase === 'loading' || phase === 'ready';

  useEffect(() => {
    const container = stage.current;
    if (!active || !container) return;
    let alive = true;
    let viewer: HTMLElement | undefined;
    const loaded = () => {
      window.clearTimeout(timer);
      if (alive) onPhase('ready');
    };
    const failed = () => {
      window.clearTimeout(timer);
      if (!alive) return;
      alive = false;
      failures.current += 1;
      onPhase('error');
    };
    const timer = window.setTimeout(failed, GIVE_UP_AFTER_MS);
    const start = async () => {
      if (!canDraw3d()) return failed();
      // The viewer is a custom element, defined once for the page by importing it.
      if (!customElements.get('model-viewer')) await import('@google/model-viewer');
      if (!alive) return;
      viewer = document.createElement('model-viewer');
      viewer.addEventListener('load', loaded);
      viewer.addEventListener('error', failed);
      const attributes = {
        alt: `${title} in 3D`,
        'camera-controls': '',
        'disable-pan': '',
        'camera-orbit': openingOrbit(container),
        'field-of-view': FIELD_OF_VIEW,
        // Never under the floor, and never so close or so far that the car is lost.
        'min-camera-orbit': 'auto 10deg 40%',
        'max-camera-orbit': 'auto 90deg 125%',
        // A vertical swipe still scrolls the page.
        'touch-action': 'pan-y',
        exposure: '0.82',
        'shadow-intensity': '1',
        'shadow-softness': '0.85',
        'interaction-prompt': 'none',
        loading: 'eager',
      };
      for (const [name, value] of Object.entries(attributes)) viewer.setAttribute(name, value);
      viewer.style.cssText =
        'display:block;width:100%;height:100%;--progress-bar-color:#808287;--poster-color:transparent';
      container.replaceChildren(viewer);
      viewer.setAttribute('src', failures.current ? `${src}?retry=${failures.current}` : src);
    };
    void start().catch(failed);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      viewer?.removeEventListener('load', loaded);
      viewer?.removeEventListener('error', failed);
      viewer?.remove();
    };
  }, [active, src, title, onPhase]);

  function resetCamera() {
    const viewer = stage.current?.querySelector<Viewer>('model-viewer');
    if (!viewer || !stage.current) return;
    viewer.cameraOrbit = openingOrbit(stage.current);
    viewer.fieldOfView = FIELD_OF_VIEW;
    viewer.jumpCameraToGoal();
  }

  return (
    <>
      <div className="relative">
        {/* Kept in place (only unseen) while the model shows, so the card keeps its height. */}
        <div className={cn(phase === 'ready' && 'invisible')}>{children}</div>
        {active ? (
          <div
            ref={stage}
            aria-hidden={phase !== 'ready'}
            className={cn(
              'absolute inset-0 overflow-hidden',
              'bg-[radial-gradient(ellipse_at_50%_55%,#fff,#e3e6eb)] dark:bg-[radial-gradient(ellipse_at_50%_42%,#54545a,#1e1e23)]',
              // Loading happens behind the photos: the viewer needs its real size to draw.
              phase === 'ready' ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
        <span role="status" aria-live="polite" className="min-w-[86px] flex-1 leading-relaxed">
          {STATUS[phase]}
        </span>
        {phase === 'ready' ? (
          <Button
            type="button"
            variant="ghost"
            className="h-11 rounded-full px-2.5 text-[13px] font-semibold"
            onClick={resetCamera}
          >
            Reset
          </Button>
        ) : null}
        <Button
          type="button"
          className="h-11 rounded-full px-4 text-[13px] font-semibold"
          onClick={() => onPhase(active ? 'photos' : 'loading')}
        >
          {active ? null : <BoxIcon aria-hidden />}
          {SWITCH[phase]}
        </Button>
      </div>
    </>
  );
}
