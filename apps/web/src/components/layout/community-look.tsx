'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { addLook, lookIsOver, readLook } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { timedForVisitors } from './nav';

const KEY = 'carza:community-look';

function kept() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
// Another tab's count, this tab's own, and coming back to the page (a new day may have begun).
const subscribe = (onChange: () => void) => {
  window.addEventListener('storage', onChange);
  window.addEventListener(KEY, onChange);
  document.addEventListener('visibilitychange', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(KEY, onChange);
    document.removeEventListener('visibilitychange', onChange);
  };
};
// A yes or no, so it stays the same between renders until the look is over.
const isOver = () => lookIsOver(readLook(kept(), new Date()));

/**
 * A visitor without an account looks around Community 5 minutes a day on this device (Mahdy,
 * 2026-12-17); then the screens where they browse it (`timedForVisitors`) ask them to join or sign in
 * to keep browsing. Time counts only while one is open and in sight. The welcome screen, a single event
 * or post opened from its link, and the rest of the app (the Marketplace) don't count and aren't
 * covered, and the tabs stay usable.
 */
export function CommunityLook() {
  const pathname = usePathname();
  const params = useSearchParams();
  // Plain "/" is the welcome screen for a visitor; "/?feed=…" is the feed.
  const here = timedForVisitors(pathname) && !(pathname === '/' && !params.has('feed'));
  const over = useSyncExternalStore(subscribe, isOver, () => false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!here || over) return;
    const tick = setInterval(() => {
      if (document.hidden) return;
      try {
        localStorage.setItem(KEY, JSON.stringify(addLook(kept(), 1000, new Date())));
      } catch {
        return;
      }
      window.dispatchEvent(new Event(KEY));
    }, 1000);
    return () => clearInterval(tick);
  }, [here, over]);

  // Behind the wall: nothing reachable by keyboard or screen reader, no video playing, no scrolling;
  // and the wall itself is what's read first.
  const walled = here && over;
  useEffect(() => {
    if (!walled) return;
    const behind = [
      document.getElementById('main'),
      document.querySelector<HTMLElement>('nav[aria-label="Community"]'),
    ].filter((el) => el !== null);
    for (const el of behind) el.inert = true;
    for (const video of document.querySelectorAll('main video'))
      (video as HTMLVideoElement).pause();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    heading.current?.focus();
    return () => {
      for (const el of behind) el.inert = false;
      document.body.style.overflow = overflow;
    };
  }, [walled, pathname]);

  if (!walled) return null;
  const query = params.toString();
  const next = encodeURIComponent(`${pathname}${query ? `?${query}` : ''}`);
  return (
    <div
      role="dialog"
      aria-labelledby="community-look"
      className="bg-background/85 fixed inset-0 z-[35] grid place-items-center px-6 backdrop-blur-sm"
    >
      <div className="bg-background flex w-full max-w-sm flex-col gap-4 rounded-3xl border p-6 text-center shadow-xl">
        <h2
          id="community-look"
          ref={heading}
          tabIndex={-1}
          className="font-display text-xl font-bold outline-none"
        >
          Keep browsing Community
        </h2>
        <p className="text-muted-foreground text-sm">
          You’ve had today’s look around. Join Carza to keep browsing, or sign in. The Marketplace
          is open either way.
        </p>
        <Button asChild size="lg">
          <Link href={`/sign-up?next=${next}` as Route}>Join Carza</Link>
        </Button>
        <p className="text-muted-foreground text-sm">
          Already part of Carza?{' '}
          <Link
            href={`/sign-in?next=${next}` as Route}
            className="text-foreground font-semibold underline-offset-4 hover:underline"
          >
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
