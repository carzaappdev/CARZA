'use client';

import { usePathname } from 'next/navigation';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { isReelPlayer } from './nav';
import { TabLinks, type BusinessTabs } from './tab-links';

/**
 * Fixed bottom tabs on phones (a floating pill in the full experience). The site shell pads the page so content never hides under it.
 * On the reel player it uses the dark palette, so a light theme doesn't put a white bar under black video.
 */
export function MobileTabBar({
  creator,
  username,
  business = null,
  visitor = false,
}: {
  creator: boolean;
  username: string | null;
  /** Someone working in a business login: that login's tabs take the members' place. */
  business?: BusinessTabs | null;
  /** Nobody is signed in: the members' own tabs ask them to join. */
  visitor?: boolean;
}) {
  const dark = isReelPlayer(usePathname());
  return (
    <nav
      data-under-welcome
      aria-label="Main"
      className={cn(
        'bg-background/95 supports-[backdrop-filter]:bg-background/80 text-foreground fixed z-40 backdrop-blur md:hidden',
        // The full experience floats the tabs as a rounded pill; the launch app keeps the edge-to-edge bar.
        FULL_EXPERIENCE
          ? 'inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] mx-auto max-w-md rounded-full border p-1.5 shadow-lg'
          : 'inset-x-0 bottom-0 border-t pb-[env(safe-area-inset-bottom)]',
        dark && 'dark',
      )}
    >
      <TabLinks
        variant="bar"
        creator={creator}
        username={username}
        business={business}
        visitor={visitor}
      />
    </nav>
  );
}
