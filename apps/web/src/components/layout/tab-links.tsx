'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { cn } from '@/lib/utils';
import { isActive, TAB_BAR } from './nav';

/** The main app tabs. `bar` is the fixed bottom bar on phones; `header` is the row in the desktop header. */
export function TabLinks({ variant }: { variant: 'bar' | 'header' }) {
  const pathname = usePathname();
  const bar = variant === 'bar';
  // The full experience's phone bar is a floating pill of five icons; the active one is filled.
  const pill = bar && FULL_EXPERIENCE;
  return (
    <ul
      className={cn(
        bar
          ? TAB_BAR.length === 5
            ? 'grid grid-cols-5'
            : 'grid grid-cols-4'
          : 'flex items-center gap-1',
      )}
    >
      {TAB_BAR.map((item) => {
        const active = isActive(item, pathname, TAB_BAR);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? 'page' : undefined}
              aria-label={pill ? item.label : undefined}
              className={cn(
                'focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px] transition-colors',
                pill
                  ? 'flex h-11 items-center justify-center rounded-full'
                  : bar
                    ? 'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium focus-visible:ring-inset'
                    : 'flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold',
                active
                  ? bar && !pill
                    ? 'text-primary'
                    : 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <item.Icon
                className={cn('size-5', bar && !pill && active && 'stroke-[2.5]')}
                aria-hidden
              />
              {pill ? null : bar ? (item.short ?? item.label) : item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
