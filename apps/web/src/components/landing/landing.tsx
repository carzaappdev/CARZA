import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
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

const BUTTON =
  'focus-visible:ring-ring/50 grid h-12 flex-1 place-items-center rounded-full border-2 border-black text-lg font-bold outline-none focus-visible:ring-[3px] dark:border-white';

/** Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet. */
export function Landing() {
  return (
    <div
      data-welcome
      className="fixed inset-0 z-50 overflow-y-auto bg-white text-black dark:bg-black dark:text-white"
    >
      <ThemeFlip className="absolute top-[calc(0.75rem+env(safe-area-inset-top))] left-4" />
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center gap-[clamp(2.5rem,6.5svh,4.5rem)] px-6 pt-28 pb-20 text-center">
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
          <p className="mt-4 flex items-center justify-center gap-3 text-base font-medium">
            Cars <span aria-hidden>|</span> Culture <span aria-hidden>|</span> Community
          </p>
        </div>

        <div className="w-full">
          <Image
            src="/brand/home-road-light.webp"
            alt=""
            width={787}
            height={330}
            unoptimized
            priority
            className="h-auto w-full mix-blend-multiply dark:hidden"
          />
          <Image
            src="/brand/home-road-dark.webp"
            alt=""
            width={732}
            height={280}
            unoptimized
            priority
            className="hidden h-auto w-full mix-blend-screen dark:block"
          />
        </div>

        <p className="max-w-xs text-lg leading-snug font-medium text-balance">
          Watch, discover and connect with your car community
        </p>

        <div className="flex w-full gap-3">
          <Link href="/sign-in" className={BUTTON}>
            Sign In
          </Link>
          <Link
            href="/sign-up"
            className={`${BUTTON} bg-black text-white dark:bg-white dark:text-black`}
          >
            Join Carza
          </Link>
        </div>
      </div>
    </div>
  );
}
