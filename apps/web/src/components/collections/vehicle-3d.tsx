'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BoxIcon, ChevronLeftIcon } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { VEHICLE_MODEL, vehicleNameParts } from '@carza/shared';
import { Wordmark } from '@/components/brand/wordmark';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** The photos; fetching the model; the model on show; or the photos again, after the model failed. */
type Phase = 'photos' | 'loading' | 'ready' | 'error';

const FIELD_OF_VIEW = '22deg';
/** The opening view: three-quarters from the front, slightly above. */
const OPENING_ANGLES = '-45deg 79.6deg';
/**
 * How long the model may go without getting anywhere (no more of the file arriving, or nothing drawn
 * once it has) before the photos come back. It is not a limit on the whole download: a big model on a
 * slow connection takes as long as it takes, and Cancel is there throughout.
 */
const STALLED_AFTER_MS = 30_000;

type Viewer = HTMLElement & {
  cameraOrbit: string;
  fieldOfView: string;
  getCameraOrbit(): { theta: number; phi: number };
  jumpCameraToGoal(): void;
};

/**
 * How far the camera stands, as a share of the viewer's own distance. The design team framed the car
 * at 72% of it, in a stage 1.56 times as wide as it is tall. In a stage wider than it is tall the
 * viewer sizes a model by the stage's height: at that one distance a squarer stage would cut the car
 * off at both sides, and a wider one would run it under the title and the buttons. So the distance
 * follows the stage's shape, between two ends. In a stage taller than it is wide (a phone held
 * upright) the viewer goes by the width itself, and the far end holds. Measured with the first
 * model, the car fills about three quarters of the width, or on a wide screen a little under half
 * the height, whichever is the smaller.
 */
function cameraDistance(stage: HTMLElement) {
  const shape = stage.clientWidth / Math.max(stage.clientHeight, 1);
  return Math.min(110, Math.max(76, Math.round((72 * 1.56) / shape)));
}

/** Never under the floor, and never so close or so far that the car is lost. */
const cameraLimits = (distance: number) => ({
  'min-camera-orbit': `auto 10deg ${Math.round(distance * 0.45)}%`,
  'max-camera-orbit': `auto 90deg ${Math.round(distance * 1.4)}%`,
});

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

// The studio's own buttons. It is light in both themes, so they don't follow the app's colours.
const studioButton =
  'inline-flex h-11 items-center gap-1 rounded-full text-[13px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-[#236fd2]/60';

/**
 * A vehicle's photos with its 3D model one tap away. The photos always come first, and stay where
 * they are: "View in 3D" opens the model over the whole screen, where a drag turns it all the way
 * round and a pinch (or the scroll wheel) zooms, and "Photos" or Escape comes back. Neither the
 * viewer's code nor the model's file is fetched until someone asks for 3D, and if either fails, or
 * the device can't draw 3D, the screen closes again and the photos are simply still there.
 *
 * The model stands in the studio the design team drew it in: a light grey backdrop in both themes
 * (as the photos' is), with the vehicle's make and model at the top right and the Carza logo at the
 * bottom right. Those are on the backdrop, behind the model: zoomed in, the car passes in front of
 * them, and a finger on them still turns the car. The buttons are in front, at the bottom left.
 *
 * `src` is where the model is asked for. The server only names it for a model this viewer may have, and
 * checks again when it is asked. `bytes` is the file's size, to say how far the download has got.
 * Give it the model's id as its `key`: another vehicle's model, or a replaced one, then starts from
 * its own photos.
 */
export function Vehicle3D({
  title,
  src,
  bytes,
  children,
}: {
  title: string;
  src: string;
  bytes: number;
  /** The photo viewer. It stays in the page; the model opens over it. */
  children: ReactNode;
}) {
  // Where the viewer goes. Held as state, not a ref: it is only there once the screen has opened,
  // and the model has to start then, not before.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  // The model's file once it has arrived, kept for as long as this model is on screen: going back
  // to the photos and into 3D again costs nothing.
  const file = useRef<string | null>(null);
  // Whether a try has failed. It only changes how the file is asked for, so it matters only while
  // the file hasn't arrived: once it has, another try draws the copy that is here.
  const hasFailed = useRef(false);
  // The button that opened the studio: the keyboard goes back to it when the studio closes.
  const opener = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<Phase>('photos');
  const [percent, setPercent] = useState<number | null>(null);
  const active = phase === 'loading' || phase === 'ready';
  const name = vehicleNameParts(title);
  // A long name is set smaller: it is never cut short, and still leaves the car its room.
  const longName = name.model.length + name.rest.length > 24;

  useEffect(
    () => () => {
      if (file.current) URL.revokeObjectURL(file.current);
      // Gone with its address: a copy that is no longer there must never be drawn again.
      file.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!active || !stage) return;
    const stop = new AbortController();
    let viewer: Viewer | undefined;
    let resized: ResizeObserver | undefined;
    let stalled = 0;
    const giveUp = () => {
      window.clearTimeout(stalled);
      // Stopped on purpose (Cancel, Photos, another vehicle): that isn't a failure.
      if (stop.signal.aborted) return;
      stop.abort();
      hasFailed.current = true;
      setPhase('error');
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
      if (!stop.signal.aborted) setPhase('ready');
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
      const made = document.createElement('model-viewer') as Viewer;
      viewer = made;
      made.addEventListener('load', shown);
      made.addEventListener('error', giveUp);
      // Reading a big model into the graphics card takes a while on a slow phone: that is not a stall.
      made.addEventListener('progress', stillGoing);
      let distance = cameraDistance(stage);
      const attributes = {
        'camera-controls': '',
        'disable-pan': '',
        'camera-orbit': `${OPENING_ANGLES} ${distance}%`,
        'field-of-view': FIELD_OF_VIEW,
        ...cameraLimits(distance),
        // The studio is the whole screen: there is no page under it to scroll, so every drag is
        // the camera's.
        'touch-action': 'none',
        exposure: '0.82',
        'shadow-intensity': '1',
        'shadow-softness': '0.85',
        'interaction-prompt': 'none',
        loading: 'eager',
      };
      for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
      // The studio says how far the model has got; the viewer's own bar would say it twice.
      made.style.cssText =
        'display:block;width:100%;height:100%;--progress-bar-color:transparent;--poster-color:transparent';
      // The viewer's own place for the keyboard is inside it, where the studio's Tab order doesn't
      // look: Tab would only ever go round the buttons. So the viewer takes a place in that order
      // itself, and hands the keyboard on to the part of it that the arrow keys turn the car from.
      made.tabIndex = 0;
      made.addEventListener('focus', () =>
        made.shadowRoot?.querySelector<HTMLElement>('.userInput')?.focus(),
      );
      stage.replaceChildren(made);
      made.setAttribute('src', model);
      // A phone turned on its side, or a window resized, is a stage of another shape. The camera
      // keeps the angle it was left at and takes the distance that shape calls for.
      resized = new ResizeObserver(() => {
        const next = cameraDistance(stage);
        if (next === distance) return;
        distance = next;
        for (const [name, value] of Object.entries(cameraLimits(next))) {
          made.setAttribute(name, value);
        }
        const { theta, phi } = made.getCameraOrbit();
        made.cameraOrbit = `${theta}rad ${phi}rad ${next}%`;
        made.jumpCameraToGoal();
      });
      resized.observe(stage);
    };
    void start().catch(giveUp);

    return () => {
      window.clearTimeout(stalled);
      stop.abort();
      resized?.disconnect();
      viewer?.removeEventListener('load', shown);
      viewer?.removeEventListener('error', giveUp);
      viewer?.removeEventListener('progress', stillGoing);
      viewer?.remove();
    };
  }, [active, stage, src, bytes]);

  // The viewer's name for screen readers follows the vehicle's, without starting the model again.
  useEffect(() => {
    stage?.querySelector('model-viewer')?.setAttribute('alt', `${title} in 3D`);
  }, [stage, title, phase]);

  function resetCamera() {
    const viewer = stage?.querySelector<Viewer>('model-viewer');
    if (!viewer || !stage) return;
    viewer.cameraOrbit = `${OPENING_ANGLES} ${cameraDistance(stage)}%`;
    viewer.fieldOfView = FIELD_OF_VIEW;
    viewer.jumpCameraToGoal();
  }

  // Into the studio or out of it: either way the count of what has arrived starts again.
  function go(next: Phase) {
    setPercent(null);
    setPhase(next);
  }

  return (
    <>
      {children}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
        <p role="status" className="min-w-[86px] flex-1 leading-relaxed">
          {phase === 'error' ? '3D unavailable. Photos shown.' : 'Interactive view'}
        </p>
        <Button
          ref={opener}
          type="button"
          className="h-11 rounded-full px-4 text-[13px] font-semibold"
          onClick={() => go('loading')}
        >
          <BoxIcon aria-hidden />
          {phase === 'error' ? 'Retry 3D' : 'View in 3D'}
        </Button>
      </div>

      <Dialog.Root open={active} onOpenChange={(stays) => !stays && go('photos')}>
        <Dialog.Portal>
          {/* Under the studio: it keeps the page behind from scrolling. */}
          <Dialog.Overlay className="fixed inset-0 z-50" />
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
            className={cn(
              // The same in both themes, and where the system forces its own colours: the title,
              // the logo and the buttons are made for this backdrop.
              'data-[state=open]:animate-in data-[state=open]:fade-in-0 fixed inset-0 z-50 overflow-hidden bg-[radial-gradient(ellipse_at_center,#f9fafb,#e2e4e7)] outline-none forced-color-adjust-none',
              // The studio's margins, as the design team drew them: wider on wider screens, and
              // clear of a phone's own edges.
              '[--edge:clamp(22px,4.1vw,86px)] max-[365px]:[--edge:15px]',
              '[--top:calc(32px+env(safe-area-inset-top))] sm:[--top:calc(clamp(24px,5.8vh,84px)+env(safe-area-inset-top))]',
              '[--bottom:calc(30px+env(safe-area-inset-bottom))] sm:[--bottom:calc(clamp(24px,4.15vh,64px)+env(safe-area-inset-bottom))]',
            )}
          >
            <Dialog.Title className="sr-only">{title} in 3D</Dialog.Title>
            {/* Shown, not read out: the screen is named by its title, and the viewer by its `alt`. */}
            <div aria-hidden>
              <div className="absolute top-[var(--top)] right-[var(--edge)] max-w-[calc(100%-2*var(--edge))] text-right">
                {name.make ? (
                  // The margin takes back the space the tracking leaves after the last letter.
                  <p className="-mr-[0.31em] mb-[0.91em] text-[9.5px] leading-none font-extrabold tracking-[0.31em] break-words text-[#444a52] uppercase sm:text-[length:clamp(10px,0.88vw,15px)]">
                    {name.make}
                  </p>
                ) : null}
                <p
                  className={cn(
                    // The size first: given after the line height, it would take it back.
                    longName
                      ? 'text-[23px] max-[365px]:text-xl sm:text-[length:clamp(23px,2.65vw,50px)]'
                      : 'text-[30px] max-[365px]:text-[26px] sm:text-[length:clamp(30px,3.45vw,65px)]',
                    'leading-[1.15] font-[620] tracking-[-0.045em] text-balance break-words text-[#14181e]',
                  )}
                >
                  {name.model}
                  {name.rest ? <span className="font-[360]"> {name.rest}</span> : null}
                </p>
              </div>
              {/* Level with the buttons. On a phone its `sizes` is the page header's, so the file is
                  the one already fetched. */}
              <div className="absolute right-[var(--edge)] bottom-[var(--bottom)] flex h-11 items-center">
                <Wordmark
                  tone="light"
                  size="h-4 sm:h-[clamp(16px,1.6vw,26px)]"
                  sizes="(min-width: 640px) 150px, 110px"
                />
              </div>
            </div>
            <div ref={setStage} className="absolute inset-0" />
            {/* One line for both, so a screen reader hears it change: in the middle of the studio
                while the model comes, then over the buttons. */}
            <p
              role="status"
              className={cn(
                'pointer-events-none absolute',
                phase === 'ready'
                  ? 'bottom-[calc(var(--bottom)+3.5rem)] left-[var(--edge)] text-xs font-semibold text-[#5b616a] [@media(max-height:570px)]:sr-only'
                  : "top-1/2 left-1/2 max-w-[86vw] -translate-x-1/2 -translate-y-1/2 text-center text-sm font-[650] text-[#444a52] before:mx-auto before:mb-3.5 before:block before:size-[25px] before:animate-spin before:rounded-full before:border-2 before:border-[#bfc4ca] before:border-t-[#15191f] before:content-['']",
              )}
            >
              {phase === 'ready' ? (
                <>
                  <span>Drag to rotate</span>
                  <span aria-hidden> · </span>
                  <span className="pointer-coarse:hidden">Scroll to zoom</span>
                  <span className="hidden pointer-coarse:inline">Pinch to zoom</span>
                </>
              ) : (
                <>
                  <span>Loading 3D…</span>
                  {/* Shown, not read out: it changes many times a second. */}
                  {percent !== null ? (
                    <span aria-hidden className="tabular-nums">
                      {' '}
                      {percent}%
                    </span>
                  ) : null}
                </>
              )}
            </p>
            <div className="absolute bottom-[var(--bottom)] left-[var(--edge)] flex gap-2">
              <button
                type="button"
                className={cn(
                  studioButton,
                  'bg-[#191d23] text-white hover:bg-[#191d23]/90',
                  phase === 'ready' ? 'pr-5 pl-3' : 'px-5',
                )}
                onClick={() => go('photos')}
              >
                {phase === 'ready' ? (
                  <>
                    <ChevronLeftIcon className="size-4" aria-hidden />
                    Photos
                  </>
                ) : (
                  'Cancel'
                )}
              </button>
              {phase === 'ready' ? (
                <button
                  type="button"
                  className={cn(
                    studioButton,
                    'border border-white/90 bg-white/65 px-4 text-[#414851] shadow-[0_1px_2px_#12161908,0_7px_22px_-9px_#11192529] backdrop-blur-lg hover:bg-white',
                  )}
                  onClick={resetCamera}
                >
                  Reset
                </button>
              ) : null}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
