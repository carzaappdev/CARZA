import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverEnv } from '@/env/server';
import { Wordmark } from '@/components/brand/wordmark';
import { WaitlistForm } from '@/components/coming-soon/waitlist-form';
import { hasPlayAccess, playMembersOnly } from '@/lib/play-pass';
import { comingSoonEnabled } from '@/lib/route-guard';

// Reads COMING_SOON_ENABLED on each request, so it follows the same switch as the proxy.
export const dynamic = 'force-dynamic';

const DESCRIPTION =
  'Join the CARZA founding member waitlist for launch updates and early-access announcements.';

export const metadata: Metadata = {
  title: 'Coming Soon',
  description: DESCRIPTION,
  // Setting openGraph here replaces the root one, so repeat the site's share image (app/opengraph-image.png).
  openGraph: {
    title: 'CARZA · Coming Soon',
    description: DESCRIPTION,
    images: [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'CARZA' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
  // Lets the page use the full screen on notched phones; the padding below respects the safe areas.
  viewportFit: 'cover',
};

/**
 * The Coming Soon screen. The proxy shows it (as a rewrite, so the address bar keeps the URL people
 * opened) at every app URL while COMING_SOON_ENABLED=true; it's a 404 when the mode is off.
 */
export default async function ComingSoonPage() {
  if (!comingSoonEnabled(serverEnv.COMING_SOON_ENABLED)) notFound();
  // A browser that joined before (valid play pass) starts on the confirmation, with the game one tap away.
  const returning = await hasPlayAccess();
  return (
    <>
      {/* Black behind iOS overscroll and the browser chrome too, whatever theme the app was in. */}
      <style>{'html,body{background:#000;color-scheme:dark}'}</style>
      <main
        data-standalone-page
        className="flex min-h-dvh flex-col items-center overflow-x-hidden bg-black px-5 pt-[max(env(safe-area-inset-top),3.5rem)] pb-[max(env(safe-area-inset-bottom),1.5rem)] text-white"
      >
        <div className="flex w-full max-w-[400px] flex-1 flex-col justify-center py-8">
          <div className="flex justify-center">
            <Wordmark tone="dark" size="h-10 sm:h-[2.9rem]" sizes="260px" priority />
          </div>

          <h1 className="font-display mt-16 text-center text-[clamp(1.6rem,8.4vw,2.5rem)] leading-none font-extrabold tracking-[0.12em] -mr-[0.12em] whitespace-nowrap sm:mt-20">
            COMING SOON
          </h1>
          <p className="mt-5 text-center text-lg font-medium tracking-wide text-neutral-300">
            Cars. Culture. Community.
          </p>
          <p className="mt-8 text-center text-base leading-relaxed text-neutral-400">
            {DESCRIPTION}
          </p>

          <WaitlistForm returning={returning} openPlay={!playMembersOnly()} />
        </div>

        <footer className="mt-8 flex gap-6 text-sm text-neutral-500">
          <Link
            href="/privacy"
            className="rounded py-2 outline-none hover:text-neutral-300 focus-visible:ring-2 focus-visible:ring-white/40"
          >
            Privacy
          </Link>
          <Link
            href="/terms"
            className="rounded py-2 outline-none hover:text-neutral-300 focus-visible:ring-2 focus-visible:ring-white/40"
          >
            Terms
          </Link>
        </footer>
      </main>
    </>
  );
}
