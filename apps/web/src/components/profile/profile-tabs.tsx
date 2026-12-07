import type { Route } from 'next';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export type ProfileTab = { key: string; label: string; href: Route };

/** The three sections of a profile. The first is Collections for a Creator, My Garage for everyone else. */
export function ProfileTabs({ tabs, current }: { tabs: ProfileTab[]; current: string }) {
  return (
    <nav aria-label="Profile sections" className="mt-3 grid grid-cols-3 border-b">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? 'page' : undefined}
          className={cn(
            'focus-visible:ring-ring/50 -mb-px flex h-11 items-center justify-center border-b-2 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
            tab.key === current
              ? 'border-foreground text-foreground'
              : 'text-muted-foreground hover:text-foreground border-transparent',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Posts, replies and reels inside the Posts tab. */
export function PostKinds({ kinds, current }: { kinds: ProfileTab[]; current: string }) {
  return (
    <nav
      aria-label="Kinds of post"
      className="bg-card mb-1 inline-flex gap-0.5 rounded-full border p-[3px]"
    >
      {kinds.map((kind) => (
        <Link
          key={kind.key}
          href={kind.href}
          aria-current={kind.key === current ? 'page' : undefined}
          className={cn(
            'focus-visible:ring-ring/50 rounded-full px-3.5 py-1.5 text-xs font-semibold outline-none focus-visible:ring-[3px]',
            kind.key === current
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {kind.label}
        </Link>
      ))}
    </nav>
  );
}
