'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { COMMUNITY_TABS, isReelPlayer } from './nav';

/**
 * Community | Watch | Events, across the top of those three screens in the full experience. Over the
 * full-screen video player it floats in white instead of taking a row of its own.
 */
export function CommunityTabs() {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE || !COMMUNITY_TABS.some((t) => t.href === pathname)) return null;
  const overVideo = isReelPlayer(pathname);
  return (
    <nav
      aria-label="Community"
      className={cn(
        overVideo
          ? // Narrow and centred, so it sits between the player's own title and its + button.
            'fixed top-[env(safe-area-inset-top)] left-1/2 z-30 w-[62%] -translate-x-1/2 text-sm text-white md:static md:w-auto md:translate-x-0 md:text-inherit'
          : 'bg-background border-b text-[15px]',
      )}
    >
      <ul className="mx-auto grid max-w-[640px] grid-cols-3">
        {COMMUNITY_TABS.map((tab) => {
          const active = tab.href === pathname;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'focus-visible:ring-ring/50 relative flex h-12 items-center justify-center font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
                  !active && 'opacity-60 hover:opacity-100',
                )}
              >
                {tab.label}
                {active ? (
                  <span
                    aria-hidden
                    className="absolute inset-x-6 bottom-0 h-[3px] rounded-full bg-current"
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
