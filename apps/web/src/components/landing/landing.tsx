import type { Route } from 'next';
import { DriveOff } from './drive-off';
import { ThemeFlip } from '@/components/theme/theme-toggle';

/** Opens the feed itself for a logged-out visitor (plain "/" shows the welcome screen). */
export const LOOK_AROUND_HREF = '/?feed=for-you' as Route;

/** The "A" in the wordmark: a chevron with no crossbar, as tall as the capitals. */
function Chevron() {
  return (
    <svg viewBox="0 0 100 72" aria-hidden className="h-[0.72em] w-auto fill-current">
      <path d="M0 72 39 0h22l39 72H77L50 21 23 72z" />
    </svg>
  );
}

/** Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet. */
export function Landing() {
  return (
    <div
      data-welcome
      className="fixed inset-0 z-50 overflow-x-hidden overflow-y-auto bg-white text-black dark:bg-black dark:text-white"
    >
      <ThemeFlip className="absolute top-[calc(0.75rem+env(safe-area-inset-top))] left-4" />
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center gap-[clamp(3rem,8svh,5.5rem)] px-6 pt-24 pb-18 text-center">
        <div>
          <h1
            aria-label="Carza"
            className="font-display flex items-baseline justify-center gap-[0.2em] text-5xl leading-none font-bold"
          >
            <span>C</span>
            <Chevron />
            <span>R</span>
            <span>Z</span>
            <Chevron />
          </h1>
          <p className="mt-5 flex items-center justify-center gap-3 text-base font-medium">
            Cars <span aria-hidden>|</span> Culture <span aria-hidden>|</span> Community
          </p>
        </div>

        <DriveOff tagline="Everything cars, all in one place" />
      </div>
    </div>
  );
}
