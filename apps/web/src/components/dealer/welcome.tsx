'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Wordmark } from '@/components/brand/wordmark';

/** How long the welcome stays up before the dashboard opens by itself. */
const HOLD_MS = 2200;

/**
 * "Welcome, [business]": shown once after a business login, on the way to the dashboard. The name
 * comes from the server, which has already checked this person belongs to that approved business.
 * `experience` names the door's kind: "Dealer experience", "Service experience".
 */
export function DealerWelcome({
  name,
  experience,
  href,
}: {
  name: string;
  experience: string;
  href: Route;
}) {
  const router = useRouter();
  useEffect(() => {
    router.prefetch(href);
    const timer = setTimeout(() => router.replace(href), HOLD_MS);
    return () => clearTimeout(timer);
  }, [router, href]);

  const rise = 'animate-in fade-in slide-in-from-bottom-2 fill-mode-backwards duration-700';
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center py-12 text-center">
      <Wordmark size="h-8" sizes="180px" className="animate-in fade-in duration-700" />
      <p className="text-muted-foreground animate-in fade-in mt-2 text-[11px] tracking-[0.2em] uppercase duration-700">
        {experience}
      </p>
      <span
        aria-hidden
        className="bg-foreground mt-10 mb-4 h-0.5 w-14 animate-[dealer-line_1.25s_ease-out]"
      />
      <p className={`text-muted-foreground text-sm delay-300 ${rise}`}>Welcome</p>
      <h1
        className={`font-display mt-1 max-w-full text-2xl font-extrabold tracking-tight break-words delay-500 ${rise}`}
      >
        {name}
      </h1>
      <p className={`text-muted-foreground mt-2 text-xs delay-700 ${rise}`}>
        Your workspace is ready
      </p>
      <Link
        href={href}
        replace
        className={`bg-foreground text-background focus-visible:ring-ring/50 mt-8 inline-flex h-12 items-center rounded-xl px-6 text-sm font-bold outline-none focus-visible:ring-[3px] delay-1000 ${rise}`}
      >
        Enter Dashboard
      </Link>
    </div>
  );
}
