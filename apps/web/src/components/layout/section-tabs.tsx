'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { MARKETPLACE_TABS, type NavItem } from './nav';

const onTab = (tab: NavItem, pathname: string) =>
  tab.href === pathname || (tab.also?.includes(pathname) ?? false);

/**
 * The row of sections across the top of a tab's main screens (full experience only). It shows on those
 * screens and nowhere deeper.
 */
function SectionTabs({ label, tabs }: { label: string; tabs: NavItem[] }) {
  const pathname = usePathname();
  if (!FULL_EXPERIENCE || !tabs.some((tab) => onTab(tab, pathname))) return null;
  return (
    <nav aria-label={label} className="bg-background border-b text-[15px]">
      <ul className="mx-auto grid max-w-[640px] grid-cols-3">
        {tabs.map((tab) => {
          const active = onTab(tab, pathname);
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

/** Cars | Parts | Services. */
export const MarketplaceTabs = () => <SectionTabs label="Marketplace" tabs={MARKETPLACE_TABS} />;
