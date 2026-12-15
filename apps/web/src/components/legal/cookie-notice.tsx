'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { LEGAL_LINKS } from './legal';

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
 * The first welcome screen draws its own (`welcome`), at the foot of that screen's page instead of
 * pinned over it: pinned, it sat on top of the links at the bottom of the screen on a short phone.
 * Once the notice has been seen, that screen keeps the links to the policies in the same place: it
 * is the first page a visitor meets, and the notice was its only way to the Privacy Policy.
 */
export function CookieNotice({ welcome = false }: { welcome?: boolean }) {
  const dismissed = useSyncExternalStore(subscribe, read, () => true);
  const pathname = usePathname();
  // Forms come first: the sign-up screen already links the Privacy Policy next to its button.
  if (AUTH_PATHS.some((p) => pathname.startsWith(p))) return null;
  if (dismissed)
    return welcome ? (
      <nav
        aria-label="Policies"
        className="text-foreground absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-wrap justify-center gap-x-4 text-xs"
      >
        {LEGAL_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="py-1 underline-offset-4 hover:underline">
            {l.label}
          </Link>
        ))}
      </nav>
    ) : null;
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
        // On the first welcome screen the pinned one steps aside for the copy that screen draws: the
        // `in-[…]:hidden` at the end, which needs a browser that knows `:has()`.
        welcome
          ? 'text-foreground absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] border-transparent text-left'
          : 'bg-popover text-popover-foreground fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] shadow-lg md:bottom-4 in-[body:has([data-welcome])]:hidden',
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
