import type { Route } from 'next';
import { Wordmark } from '@/components/brand/wordmark';
import { CookieNotice } from '@/components/legal/cookie-notice';
import { DriveOff } from './drive-off';
import { SampleMember } from './sample-member';
import { ThemeFlip } from '@/components/theme/theme-toggle';

/** Opens the feed itself for a logged-out visitor (plain "/" shows the welcome screen). */
export const LOOK_AROUND_HREF = '/?feed=for-you' as Route;

/**
 * Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet.
 * `sampleMember`: a preview build's one-tap sign-in as its sample account (previewSampleMember).
 */
export function Landing({ sampleMember = false }: { sampleMember?: boolean }) {
  return (
    <div
      data-welcome
      className="fixed inset-0 z-50 overflow-x-hidden overflow-y-auto bg-white text-black dark:bg-black dark:text-white"
    >
      {/* Above the centred column, which spans a phone's whole width and would take their taps. */}
      <ThemeFlip className="absolute top-[calc(0.75rem+env(safe-area-inset-top))] left-4 z-10" />
      {sampleMember ? (
        <SampleMember className="absolute top-[calc(0.75rem+env(safe-area-inset-top))] right-4 z-10" />
      ) : null}
      <div className="relative mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center gap-[clamp(3rem,8svh,5.5rem)] px-6 pt-24 pb-18 text-center">
        <div>
          <Wordmark as="h1" size="h-[2.625rem]" sizes="240px" priority />
          <p className="mt-5 flex items-center justify-center gap-3 text-base font-medium">
            Cars <span aria-hidden>|</span> Culture <span aria-hidden>|</span> Community
          </p>
        </div>

        <DriveOff tagline="Everything cars, all in one place" />
        <CookieNotice welcome />
      </div>
    </div>
  );
}
