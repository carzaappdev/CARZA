'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeftIcon } from 'lucide-react';

export const WORDMARK = 'font-display text-sm font-extrabold tracking-[0.3em]';

/** Screens that fill the card themselves: first-run setup, and the dealer welcome. */
const OWN_HEADER = ['/welcome', '/dealer/welcome'];

/** Top of every account screen: a way back to the welcome screen, and the name. */
export function AuthHeader() {
  if (OWN_HEADER.includes(usePathname())) return null;
  return (
    <div className="mb-10 flex items-center justify-between">
      <Link
        href="/"
        className="focus-visible:ring-ring/50 -ml-2 flex items-center gap-2 rounded-full px-2 py-1 text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden />
        Back
      </Link>
      <span className={WORDMARK}>CARZA</span>
    </div>
  );
}
