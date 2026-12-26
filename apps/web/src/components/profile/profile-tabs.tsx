import type { Route } from 'next';
import { TabLink, TabRow } from '@/components/layout/tab-row';

type ProfileTab = { key: string; label: string; href: Route };

/** The three sections of a profile. The first is Collections for a Creator, My Garage for everyone else. */
export function ProfileTabs({ tabs, current }: { tabs: ProfileTab[]; current: string }) {
  return (
    <TabRow aria-label="Profile sections" className="mt-3 grid grid-cols-3 border-b">
      {tabs.map((tab) => (
        <TabLink
          key={tab.key}
          href={tab.href}
          selected={tab.key === current}
          className="focus-visible:ring-ring/50 data-selected:border-foreground data-selected:text-foreground not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground -mb-px flex h-11 items-center justify-center border-b-2 text-sm font-semibold outline-none not-data-selected:border-transparent focus-visible:ring-[3px] focus-visible:ring-inset"
        >
          {tab.label}
        </TabLink>
      ))}
    </TabRow>
  );
}

/** Posts, replies and reels inside the Posts tab. */
export function PostKinds({ kinds, current }: { kinds: ProfileTab[]; current: string }) {
  return (
    <TabRow
      aria-label="Kinds of post"
      className="bg-card mb-1 inline-flex gap-0.5 rounded-full border p-[3px]"
    >
      {kinds.map((kind) => (
        <TabLink
          key={kind.key}
          href={kind.href}
          selected={kind.key === current}
          className="focus-visible:ring-ring/50 data-selected:bg-primary data-selected:text-primary-foreground not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground rounded-full px-3.5 py-1.5 text-xs font-semibold outline-none focus-visible:ring-[3px]"
        >
          {kind.label}
        </TabLink>
      ))}
    </TabRow>
  );
}
