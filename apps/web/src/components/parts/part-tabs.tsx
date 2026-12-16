'use client';

import type { ReactNode } from 'react';
import { Tabs } from 'radix-ui';

/**
 * The tabs under a part, one panel on show at a time: what it is, what it is listed for, who sells
 * it. It opens on the first.
 */
export function PartTabs({
  tabs,
}: {
  tabs: { id: string; label: ReactNode; content: ReactNode }[];
}) {
  return (
    <Tabs.Root defaultValue={tabs[0]?.id} className="flex flex-col gap-4">
      <Tabs.List aria-label="About this part" className="flex border-b">
        {tabs.map((tab) => (
          <Tabs.Trigger
            key={tab.id}
            value={tab.id}
            className="text-muted-foreground hover:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground focus-visible:ring-ring/50 -mb-px h-12 flex-1 rounded-t-lg border-b-2 border-transparent px-2 text-[15px] font-semibold outline-none focus-visible:ring-[3px]"
          >
            {tab.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((tab) => (
        <Tabs.Content
          key={tab.id}
          value={tab.id}
          className="focus-visible:ring-ring/50 flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-[3px]"
        >
          {tab.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
