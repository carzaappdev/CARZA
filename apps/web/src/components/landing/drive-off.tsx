'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BUSINESS_DOORS, OPEN_DOORS } from '@/lib/business-doors';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { DASH_COUNT, DRIVE_OFF_MS, carFrames, dashFrames, strandFrames } from './drive-off-motion';

/** The scene is drawn at this size and scaled to the screen. */
const SCENE = { width: 852, height: 310 } as const;

/** Positions inside the scene, straight from the approved artwork. */
const CARS = [
  {
    name: 'lambo',
    strands: 5,
    car: { left: 230, top: 92, width: 161, height: 103, transformOrigin: '53% 47%' },
    trail: { left: 168, top: 138, width: 236, height: 132, transformOrigin: '147.33px 2.41px' },
  },
  {
    name: 'porsche',
    strands: 4,
    car: { left: 450, top: 70, width: 107, height: 75, transformOrigin: '52% 51%' },
    trail: { left: 456, top: 105, width: 172, height: 115, transformOrigin: '49.64px 3.25px' },
  },
] as const;

const LAYER = 'pointer-events-none absolute block select-none will-change-[transform,opacity]';

const BUTTON =
  'focus-visible:ring-ring/50 grid h-12 flex-1 place-items-center rounded-full border-2 border-black text-lg font-bold outline-none focus-visible:ring-[3px] dark:border-white';

/**
 * The welcome screen's road artwork, tagline and buttons. Sign In and Join Carza send both cars
 * off down the road before the page changes; anyone who asked their device for less motion goes
 * straight there. Under them, in the full app: the way in without an account, and the business logins.
 */
export function DriveOff({ tagline }: { tagline: string }) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [driving, setDriving] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function go(event: MouseEvent<HTMLAnchorElement>, href: Route) {
    // Leave new-tab clicks alone.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    if (driving) return event.preventDefault();
    const root = scene.current;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!root || !frame.current || calm || typeof root.animate !== 'function') return;

    event.preventDefault();
    setDriving(true);
    router.prefetch(href);
    root.style.transform = `scale(${frame.current.clientWidth / SCENE.width})`;
    const play = (selector: string, frames: Keyframe[]) =>
      root.querySelectorAll(selector).forEach((node) => {
        node.animate(frames, { duration: DRIVE_OFF_MS, easing: 'linear', fill: 'both' });
      });
    CARS.forEach((car, index) => {
      const frames = carFrames(index);
      play(`[data-car="${car.name}"]`, frames);
      play(`[data-trail="${car.name}"]`, frames);
      for (let band = 0; band < car.strands; band++)
        play(`[data-strand="${car.name}-${band}"]`, strandFrames(index, band));
    });
    dashFrames().forEach((frames, i) => play(`[data-dash="${i}"]`, frames));
    timer.current = window.setTimeout(() => router.push(href), DRIVE_OFF_MS + 70);
  }

  return (
    <>
      <div
        ref={frame}
        className="relative aspect-[852/310] w-[calc((100%+3rem)*1.2)] max-w-none shrink-0 overflow-hidden"
      >
        {(['light', 'dark'] as const).map((theme) => (
          <Image
            key={theme}
            src={`/brand/home-road-${theme}.webp`}
            alt=""
            width={SCENE.width}
            height={SCENE.height}
            unoptimized
            priority
            className={`h-full w-full ${theme === 'dark' ? 'hidden dark:block' : 'dark:hidden'}`}
          />
        ))}

        {/* The moving copy of the artwork. It sits on a solid background, so nothing of the still shows through. */}
        <div
          aria-hidden
          className={`absolute inset-0 bg-white dark:bg-black ${driving ? '' : 'invisible'}`}
        >
          <div ref={scene} className="relative origin-top-left overflow-hidden" style={SCENE}>
            <Image
              src="/brand/drive/road.png"
              alt=""
              width={SCENE.width}
              height={SCENE.height}
              unoptimized
              className="absolute inset-0 invert dark:invert-0"
            />
            {Array.from({ length: DASH_COUNT }, (_, i) => (
              <span
                key={i}
                data-dash={i}
                className={`${LAYER} top-0 left-0 h-6 w-1.5 origin-top rounded-[1px] bg-black opacity-0 dark:bg-white`}
              />
            ))}
            {CARS.map(({ name, strands, trail }) => (
              <div key={name} data-trail={name} className={LAYER} style={trail}>
                {Array.from({ length: strands }, (_, band) => (
                  <Image
                    key={band}
                    data-strand={`${name}-${band}`}
                    src={`/brand/drive/${name}-trail-${band}.png`}
                    alt=""
                    width={trail.width}
                    height={trail.height}
                    unoptimized
                    className={`${LAYER} inset-0 origin-[50%_2%]`}
                  />
                ))}
              </div>
            ))}
            {CARS.map(({ name, car }) => (
              <div key={name} data-car={name} className={LAYER} style={car}>
                <Image
                  src={`/brand/drive/${name}-light.png`}
                  alt=""
                  width={car.width}
                  height={car.height}
                  unoptimized
                  className="absolute inset-0 dark:hidden"
                />
                <Image
                  src={`/brand/drive/${name}.png`}
                  alt=""
                  width={car.width}
                  height={car.height}
                  unoptimized
                  className="absolute inset-0 hidden dark:block"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="max-w-xs text-lg leading-snug font-medium text-balance">{tagline}</p>

      <div className="flex w-full gap-3">
        <Link href="/sign-in" onClick={(e) => go(e, '/sign-in')} className={BUTTON}>
          Sign In
        </Link>
        <Link
          href="/sign-up"
          onClick={(e) => go(e, '/sign-up')}
          className={`${BUTTON} bg-black text-white dark:bg-white dark:text-black`}
        >
          Join Carza
        </Link>
      </div>

      {FULL_EXPERIENCE ? (
        <div className="-mt-10 flex flex-col items-center">
          {/* The Marketplace and News are open to everyone (the owner, 2026-12-14). This is the way in
              for someone who wants to look before they join. */}
          <Link
            href="/search"
            className="focus-visible:ring-ring/50 flex h-11 items-center rounded-full px-4 text-base font-semibold underline underline-offset-4 outline-none focus-visible:ring-[3px]"
          >
            Browse without an account
          </Link>
          {/* The business logins: here, on the first welcome screen, and nowhere else in the app. */}
          <nav
            aria-label="Business logins"
            className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm font-medium"
          >
            {OPEN_DOORS.map((door) => (
              <Link
                key={door}
                href={`${BUSINESS_DOORS[door].area}/login` as Route}
                className="underline-offset-4 opacity-70 hover:underline hover:opacity-100"
              >
                {BUSINESS_DOORS[door].login}
              </Link>
            ))}
          </nav>
        </div>
      ) : null}
    </>
  );
}
