'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const KEY = 'carza:cookie-notice';
const listeners = new Set<() => void>();
const AUTH_PATHS = [
  '/sign-in',
  '/sign-up',
  '/welcome',
  '/reset-password',
  '/update-password',
  '/join',
];

function read() {
  // Standalone pages (the Coming Soon screen) set no cookies of their own and keep their layout clean.
  if (document.querySelector('[data-standalone-page]')) return true;
  try {
    return localStorage.getItem(KEY) === 'ok';
  } catch {
    return true; // Storage blocked: don't nag on every page.
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Carza only sets essential cookies (sign-in session, remembered ZIP), so this is a notice, not a consent
 * prompt. Shown once per browser; hidden during server render so it never flashes for returning people.
 *
 * The first welcome screen draws its own (`welcome`), in its place on that screen (in the panel at the
 * foot, under Browse as guest and Sign in) instead of pinned over it: pinned, it sat on top of those
 * links on a short phone. Once it has been seen, that screen's More options has Privacy. In a
 * conversation it would sit on the message box, so there it waits for the next screen.
 */
export function CookieNotice({ welcome = false }: { welcome?: boolean }) {
  const dismissed = useSyncExternalStore(subscribe, read, () => true);
  const pathname = usePathname();
  // Forms come first: the sign-up screen already links the Privacy Policy next to its button.
  if (AUTH_PATHS.some((p) => pathname.startsWith(p))) return null;
  if (dismissed) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, 'ok');
    } catch {
      // Storage blocked: it'll show again next visit, which is fine.
    }
    listeners.forEach((cb) => cb());
  };
  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className={cn(
        'z-50 mx-auto flex max-w-xl items-center gap-3 rounded-full border py-1.5 pr-1.5 pl-4 text-xs sm:rounded-2xl sm:p-3 sm:pl-4 sm:text-sm',
        // On the first welcome screen the pinned one steps aside for the copy that screen draws, and in a
        // conversation for the message box: the `in-[…]:hidden` at the end, which needs a browser that
        // knows `:has()`.
        welcome
          ? 'w-full border-current/15 text-left'
          : 'bg-popover text-popover-foreground fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] shadow-lg md:bottom-4 in-[body:has([data-welcome],[data-message-box])]:hidden',
      )}
    >
      <p className="flex-1">
        <span className="sm:hidden">Essential cookies only. No ads, no tracking. </span>
        <span className="max-sm:hidden">
          Carza uses only essential cookies to keep you signed in and remember your area. No ads, no
          tracking.{' '}
        </span>
        <Link href="/privacy" className="font-semibold underline underline-offset-4">
          Privacy
        </Link>
      </p>
      <Button
        size="sm"
        className="bg-foreground text-background hover:bg-foreground/90 rounded-full"
        onClick={dismiss}
      >
        Got it
      </Button>
    </div>
  );
}
