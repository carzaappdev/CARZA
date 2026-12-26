'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type DealershipOption = { id: string; name: string };

/**
 * The switcher on phones, which have no sidebar: at the top of the dashboard, for someone who belongs to
 * more than one business. Nobody else sees it.
 */
export function PhoneDealershipSwitcher(props: {
  current: DealershipOption;
  options: DealershipOption[];
}) {
  const onDashboard = usePathname() === `/dealer/${props.current.id}`;
  if (!onDashboard || props.options.length < 2) return null;
  return (
    <div className="md:hidden">
      <DealershipSwitcher {...props} />
    </div>
  );
}

/** Switches between the businesses this user belongs to (a dealer group, a shop with branches). */
export function DealershipSwitcher({
  current,
  options,
}: {
  current: DealershipOption;
  options: DealershipOption[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="hover:bg-accent focus-visible:ring-ring/50 flex min-h-11 w-full items-center gap-2 rounded-md border px-3 text-left text-sm font-semibold outline-none focus-visible:ring-[3px]">
        <span className="flex-1 truncate">{current.name}</span>
        <ChevronsUpDownIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="sr-only">Switch business</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-muted-foreground text-xs">
          Your businesses
        </DropdownMenuLabel>
        {options.map((d) => (
          <DropdownMenuItem key={d.id} asChild>
            <Link href={`/dealer/${d.id}`} aria-current={d.id === current.id ? 'true' : undefined}>
              <span className="flex-1 truncate">{d.name}</span>
              {d.id === current.id ? <CheckIcon aria-hidden /> : null}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/dealer/join">
            <PlusIcon /> Add a dealership
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
