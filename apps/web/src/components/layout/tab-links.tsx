'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type MouseEvent } from 'react';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { AccountPrompt } from './account-prompt';
import { LOOK_AROUND_HREF, dealerTabs, isActive, tabBar, type NavItem } from './nav';

/** The business someone is working in, and what its own tools are called ("Dealer Tools"). */
export type BusinessTabs = { id: string; tools: string };

// The phone bar's columns, one per tab (written out whole so Tailwind keeps them).
const COLUMNS: Record<number, string> = {
  3: 'grid grid-cols-3',
  4: 'grid grid-cols-4',
  5: 'grid grid-cols-5',
  6: 'grid grid-cols-6',
};

/**
 * The main app tabs. `bar` is the fixed bottom bar on phones; `header` is the row in the desktop header.
 * With `business` (someone working in a business login) they are that login's three. For a `visitor`
 * (nobody signed in), the members' own tabs open a prompt to join instead of the section, and in the
 * full app Community opens the feed itself rather than the welcome screen.
 */

export function TabLinks({
  variant,
  creator,
  username,
  business = null,
  visitor = false,
}: {
  variant: 'bar' | 'header';
  creator: boolean;
  username: string | null;
  business?: BusinessTabs | null;
  visitor?: boolean;
}) {
  const pathname = usePathname();
  const [asked, setAsked] = useState<NavItem | null>(null);
  const [asking, setAsking] = useState(false);
  const tabs = business ? dealerTabs(business.id, business.tools) : tabBar(creator, username);
  const bar = variant === 'bar';
  // The full experience's phone bar is a floating pill of icons; the active one is filled.
  const pill = bar && FULL_EXPERIENCE;
  // The named tabs need about 1230px of header. Below that the full experience's header shows the icons
  // alone, each still named for screen readers and on hover.
  const compact = !bar && FULL_EXPERIENCE;
  return (
    <>
      <ul className={cn(bar ? COLUMNS[tabs.length] : 'flex items-center gap-1')}>
        {tabs.map((item) => {
          const active = isActive(item, pathname, tabs);
          // One of the members' own, and nobody is signed in: a tap opens the prompt to join.
          const gated = visitor && item.members;
          const href =
            visitor && FULL_EXPERIENCE && item.href === '/' ? LOOK_AROUND_HREF : item.href;
          const link = {
            'aria-label': pill || compact ? item.label : undefined,
            title: compact ? item.label : undefined,
            className: cn(
              'focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px] transition-colors',
              pill
                ? 'flex h-11 items-center justify-center rounded-full'
                : bar
                  ? 'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium focus-visible:ring-inset'
                  : 'flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold',
              compact && 'max-xl:px-3',
              active
                ? bar && !pill
                  ? 'text-primary'
                  : 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            ),
          };
          const face = (
            <>
              <item.Icon
                className={cn('size-5', bar && !pill && active && 'stroke-[2.5]')}
                aria-hidden
              />
              {pill ? null : compact ? (
                <span className="max-xl:hidden">{item.label}</span>
              ) : (
                item.label
              )}
            </>
          );
          return (
            <li key={item.href}>
              {item.standalone ? (
                // A page outside the app's frame: a plain link, so the browser loads it whole.
                <a href={item.href} {...link}>
                  {face}
                </a>
              ) : (
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  // Still a link (it works before the page is live, and in a new tab): a plain tap
                  // opens the prompt instead of following it. Nothing behind it is fetched ahead.
                  aria-haspopup={gated ? 'dialog' : undefined}
                  prefetch={gated ? false : undefined}
                  onClick={
                    gated
                      ? (e: MouseEvent) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          setAsked(item);
                          setAsking(true);
                        }
                      : undefined
                  }
                  {...link}
                >
                  {face}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {visitor ? (
        <AccountPrompt
          what={asked ? `open ${asked.label}` : null}
          next={asked?.href ?? null}
          open={asking}
          onOpenChange={setAsking}
        />
      ) : null}
    </>
  );
}
