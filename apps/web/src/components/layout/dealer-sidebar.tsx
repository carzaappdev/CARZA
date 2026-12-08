'use client';

import Link from 'next/link';
import { ArrowLeftIcon } from 'lucide-react';
import { CarzaLogo } from '@/components/brand/logo';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { DealershipSwitcher, type DealershipOption } from './dealership-switcher';
import { dealerNav } from './nav';
import { NavLinks } from './nav-links';

/**
 * The dealer area's sidebar, on screens wide enough for one. Phones follow the approved Dealer Tools
 * screens instead: the dashboard lists the tools, and every other screen has "Back to dashboard".
 */
export function DealerSidebar({
  current,
  options,
  manages,
}: {
  current: DealershipOption;
  options: DealershipOption[];
  /** The owner or an admin: also lists Team and Settings. */
  manages: boolean;
}) {
  return (
    <aside className="bg-muted/30 sticky top-0 hidden h-dvh w-64 shrink-0 border-r md:block">
      <div className="flex h-full flex-col gap-6 p-4">
        <CarzaLogo size="sm" />
        <DealershipSwitcher current={current} options={options} />
        <NavLinks items={dealerNav(current.id, manages)} label="Dealer Tools" />
        <div className="mt-auto flex items-center justify-between">
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground flex min-h-11 items-center gap-2 px-3 text-sm"
          >
            <ArrowLeftIcon className="size-4" aria-hidden /> Back to Carza
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
