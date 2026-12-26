'use client';

import { LogOutIcon } from 'lucide-react';
import type { BusinessKind } from '@carza/shared';
import { CarzaLogo } from '@/components/brand/logo';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { exitDealerTools } from '@/lib/actions/dealer-door';
import { DealershipSwitcher, type DealershipOption } from './dealership-switcher';
import { DEALER_SECTIONS, dealerNav } from './nav';
import { NavLinks } from './nav-links';

/**
 * The business area's sidebar, on screens wide enough for one: the tools, then Marketplace, Community
 * and News. Phones follow the approved Dealer Tools screens instead: the dashboard lists the tools,
 * every other screen has "Back to dashboard", and the three sections are in the tabs at the bottom.
 */
export function DealerSidebar({
  current,
  options,
  manages,
  kinds,
  tools,
}: {
  current: DealershipOption;
  options: DealershipOption[];
  /** The owner or an admin: also lists Team and Settings. */
  manages: boolean;
  /** What Carza has approved this business for: which tools it has. */
  kinds: readonly BusinessKind[];
  /** What its tools are called: "Dealer Tools", "Service Tools". */
  tools: string;
}) {
  return (
    <aside className="bg-muted/30 sticky top-0 hidden h-dvh w-64 shrink-0 border-r md:block">
      <div className="flex h-full flex-col gap-6 p-4">
        <CarzaLogo size="sm" />
        <DealershipSwitcher current={current} options={options} />
        <NavLinks items={dealerNav(current.id, manages, kinds)} label={tools} />
        <div className="border-t pt-4">
          <NavLinks items={DEALER_SECTIONS} label="Carza" />
        </div>
        <div className="mt-auto flex items-center justify-between">
          <form action={exitDealerTools}>
            <button
              type="submit"
              data-leaves
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex min-h-11 items-center gap-2 rounded-md px-3 text-sm outline-none focus-visible:ring-[3px]"
            >
              <LogOutIcon className="size-4" aria-hidden /> Exit {tools}
            </button>
          </form>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
