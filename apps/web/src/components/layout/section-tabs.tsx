'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import {
  COMMUNITY_TABS,
  LOOK_AROUND_HREF,
  MARKETPLACE_TABS,
  isReelPlayer,
  type NavItem,
} from './nav';

const onTab = (tab: NavItem, pathname: string) =>
  tab.href === pathname || (tab.also?.includes(pathname) ?? false);

/**
 * The row of sections across the top of a tab's main screens (full experience only). It shows on those
 * screens and nowhere deeper. Over the full-screen video player it floats in white instead of taking a
 * row of its own.
 */
function SectionTabs({
  label,
  tabs,
  visitor = false,
}: {
  label: string;
  tabs: NavItem[];
  /** Nobody is signed in: the feed's own link opens the feed, not the welcome screen. */
  visitor?: boolean;
}) {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE || !tabs.some((tab) => onTab(tab, pathname))) return null;
  const overVideo = isReelPlayer(pathname);
  return (
    <nav
      aria-label={label}
      className={cn(
        overVideo
          ? // On the left, clear of the player's sound and + buttons on the right.
            'fixed top-[env(safe-area-inset-top)] left-1 z-30 w-[66%] text-sm text-white md:static md:w-auto md:text-inherit'
          : 'bg-background border-b text-[15px]',
      )}
    >
      <ul
        className={cn(
          'mx-auto grid max-w-[640px]',
          tabs.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
        {tabs.map((tab) => {
          const active = onTab(tab, pathname);
          return (
            <li key={tab.href}>
              <Link
                href={visitor && tab.href === '/' ? LOOK_AROUND_HREF : tab.href}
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

/** Community | News | Events. */
export const CommunityTabs = ({ visitor }: { visitor: boolean }) => (
  <SectionTabs label="Community" tabs={COMMUNITY_TABS} visitor={visitor} />
);

/** Cars | Parts | Services. */
export const MarketplaceTabs = () => <SectionTabs label="Marketplace" tabs={MARKETPLACE_TABS} />;
