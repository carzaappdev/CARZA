'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BoxIcon } from 'lucide-react';
import { VEHICLE_MODEL, vehicleNameParts } from '@carza/shared';
import { Wordmark } from '@/components/brand/wordmark';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** The photos; fetching the model; the model on show; or the photos again, after the model failed. */
export type Vehicle3DPhase = 'photos' | 'loading' | 'ready' | 'error';

const FIELD_OF_VIEW = '22deg';
/**
 * How long the model may go without getting anywhere (no more of the file arriving, or nothing drawn
 * once it has) before the photos come back. It is not a limit on the whole download: a big model on a
 * slow connection takes as long as it takes, and Cancel is there throughout.
 */
const STALLED_AFTER_MS = 30_000;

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
 * Where the viewer looks for a decoder when a model is packed with one of the compressions it knows.
 * Left alone it fetches one from Google's servers, and a web font loader from another, and runs them
 * on Carza's pages. Carza's models are not packed (the admin's screen refuses one that is), and no
 * page of Carza's runs code fetched from another company: so the viewer is pointed here, where there
 * is none, and a packed model simply fails and leaves the photos.
 */
const NO_OUTSIDE_CODE = {
  dracoDecoderLocation: '/no-3d-decoder/',
  ktx2TranscoderLocation: '/no-3d-decoder/',
  lottieLoaderLocation: '/no-3d-decoder/',
};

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

/**
 * Fetches the model's file, reporting each time more of it arrives. Stopping the signal stops the
 * download itself: a model is megabytes of someone's data plan, and the viewer, given the address,
 * would carry on fetching after Cancel.
 */
async function download(
  src: string,
  options: { signal: AbortSignal; fresh: boolean; onArrived: (bytes: number) => void },
) {
  // After a failure, ask again from scratch: the link the first answer carried may be the trouble.
  const response = await fetch(src, {
    signal: options.signal,
    cache: options.fresh ? 'reload' : 'default',
  });
  if (!response.ok || !response.body) throw new Error(`The model didn't come: ${response.status}`);
  const reader = response.body.getReader();
  const pieces: BlobPart[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    bytes += value.byteLength;
    options.onArrived(bytes);
  }
  return new Blob(pieces, { type: VEHICLE_MODEL.contentType });
}

/**
 * A vehicle's photos with its 3D model one tap away: drag to turn it all the way round, pinch (or
 * scroll) to zoom, and back to the photos whenever. The photos always come first. Neither the viewer's
 * code nor the model's file is fetched until someone asks for 3D, and if either fails, or the device
 * can't draw 3D, the photos are simply still there.
 *
 * The model stands in the studio the design team drew it in: a light grey backdrop in both themes
 * (as the photos' is), with the vehicle's make and model at the top right and the Carza logo at the
 * bottom right. Those are on the backdrop, behind the model: zoomed in, the car passes in front of
 * them, and a finger never lands on anything but the car's own view.
 *
 * `src` is where the model is asked for. The server only names it for a model this viewer may have, and
 * checks again when it is asked. `bytes` is the file's size, to say how far the download has got.
 * `phase` is held by the caller, so that choosing a photo can put the model away; `onPhase` has to be
 * the same function from one render to the next, or the model starts again.
 */
export function Vehicle3D({
  title,
  src,
  bytes,
  phase,
  onPhase,
  children,
}: {
  title: string;
  src: string;
  bytes: number;
  phase: Vehicle3DPhase;
  onPhase: (phase: Vehicle3DPhase) => void;
  /** The photo viewer. The model takes exactly its place, so nothing on the page moves. */
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  // The model's file once it has arrived, kept for as long as this model is on screen: going back
  // to the photos and into 3D again costs nothing.
  const file = useRef<string | null>(null);
  // Whether a try has failed. It only changes how the file is asked for, so it matters only while
  // the file hasn't arrived: once it has, another try draws the copy that is here.
  const hasFailed = useRef(false);
  const [percent, setPercent] = useState<number | null>(null);
  const active = phase === 'loading' || phase === 'ready';
  const name = vehicleNameParts(title);
  // A long name is set smaller: it is never cut short, and still leaves the car its room.
  const longName = name.model.length + name.rest.length > 24;

  useEffect(
    () => () => {
      if (file.current) URL.revokeObjectURL(file.current);
    },
    [],
  );

  useEffect(() => {
    const container = stage.current;
    if (!active || !container) return;
    const stop = new AbortController();
    let viewer: HTMLElement | undefined;
    let stalled = 0;
    const giveUp = () => {
      window.clearTimeout(stalled);
      // Stopped on purpose (Cancel, Photos, another vehicle): that isn't a failure.
      if (stop.signal.aborted) return;
      stop.abort();
      hasFailed.current = true;
      onPhase('error');
    };
    const stillGoing = () => {
      window.clearTimeout(stalled);
      stalled = window.setTimeout(giveUp, STALLED_AFTER_MS);
    };
    const shown = () => {
      window.clearTimeout(stalled);
      // The viewer reports progress once more after this: it ends its own count of the loading
      // only after it has announced `load`. Nothing is waited for from here on, so that must not
      // start the count again: it did, and half a minute after the model appeared the photos came
      // back by themselves.
      viewer?.removeEventListener('progress', stillGoing);
      if (!stop.signal.aborted) onPhase('ready');
    };

    const start = async () => {
      if (!canDraw3d()) return giveUp();
      stillGoing();
      const [, model] = await Promise.all([
        // The viewer is a custom element, defined once for the page by importing it.
        customElements.get('model-viewer') ?? import('@google/model-viewer'),
        file.current ??
          download(src, {
            signal: stop.signal,
            fresh: hasFailed.current,
            onArrived: (arrived) => {
              stillGoing();
              setPercent(Math.min(99, Math.floor((arrived / bytes) * 100)));
            },
          }).then((blob) => (file.current = URL.createObjectURL(blob))),
      ]);
      if (stop.signal.aborted) return;
      stillGoing();
      // The viewer reads this each time one is made.
      Object.assign(window, { ModelViewerElement: NO_OUTSIDE_CODE });
      viewer = document.createElement('model-viewer');
      viewer.addEventListener('load', shown);
      viewer.addEventListener('error', giveUp);
      // Reading a big model into the graphics card takes a while on a slow phone: that is not a stall.
      viewer.addEventListener('progress', stillGoing);
      const attributes = {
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
      viewer.setAttribute('src', model);
    };
    void start().catch(giveUp);

    return () => {
      window.clearTimeout(stalled);
      stop.abort();
      viewer?.removeEventListener('load', shown);
      viewer?.removeEventListener('error', giveUp);
      viewer?.removeEventListener('progress', stillGoing);
      viewer?.remove();
    };
  }, [active, src, bytes, onPhase]);

  // The viewer's name for screen readers follows the vehicle's, without starting the model again.
  useEffect(() => {
    stage.current?.querySelector('model-viewer')?.setAttribute('alt', `${title} in 3D`);
  }, [title, phase]);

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
            aria-hidden={phase !== 'ready'}
            className={cn(
              // The same in both themes, and where the system forces its own colours: the title
              // and the logo are made for this backdrop.
              'absolute inset-0 overflow-hidden bg-[radial-gradient(ellipse_at_center,#f9fafb,#e2e4e7)] forced-color-adjust-none',
              // Loading happens behind the photos: the viewer needs its real size to draw.
              phase === 'ready' ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
          >
            {/* Shown, not read out: the vehicle is named above the photos, and the viewer by its `alt`. */}
            <div aria-hidden>
              <div className="absolute top-3.5 right-3.5 max-w-[calc(100%-1.75rem)] text-right">
                {name.make ? (
                  // The margin takes back the space the tracking leaves after the last letter.
                  <p className="-mr-[0.31em] mb-1.5 text-[9.5px] leading-none font-extrabold tracking-[0.31em] break-words text-[#444a52] uppercase">
                    {name.make}
                  </p>
                ) : null}
                <p
                  className={cn(
                    // The size first: given after the line height, it would take it back.
                    longName
                      ? 'text-xl max-[340px]:text-lg'
                      : 'text-[26px] max-[340px]:text-[22px]',
                    'leading-[1.15] font-[620] tracking-[-0.045em] text-balance break-words text-[#14181e]',
                  )}
                >
                  {name.model}
                  {name.rest ? <span className="font-[360]"> {name.rest}</span> : null}
                </p>
              </div>
              {/* `sizes` as in the page's header: the file is the one it has fetched already. */}
              <Wordmark
                tone="light"
                size="h-3.5"
                sizes="110px"
                className="absolute right-3.5 bottom-3.5"
              />
            </div>
            <div ref={stage} className="absolute inset-0" />
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
        <p className="min-w-[86px] flex-1 leading-relaxed">
          <span role="status" aria-live="polite">
            {STATUS[phase]}
          </span>
          {/* Shown, not read out: it changes many times a second. */}
          {phase === 'loading' && percent !== null ? (
            <span aria-hidden className="tabular-nums">
              {' '}
              {percent}%
            </span>
          ) : null}
        </p>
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
          onClick={() => {
            setPercent(null);
            onPhase(active ? 'photos' : 'loading');
          }}
        >
          {active ? null : <BoxIcon aria-hidden />}
          {SWITCH[phase]}
        </Button>
      </div>
    </>
  );
}
