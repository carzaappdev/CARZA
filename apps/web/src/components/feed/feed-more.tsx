'use client';

import Link from 'next/link';
import { SlidersHorizontalIcon, UsersIcon, WrenchIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * The button at the end of For You and Following (the sliders in Mahdy's design, 2026-12-18): Builds
 * and Clubs, which sat beside the feeds before, open from here.
 */
export function FeedMore() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="More in Community"
        className="hover:bg-accent focus-visible:ring-ring/50 ml-auto grid size-10 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
      >
        <SlidersHorizontalIcon className="size-5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem asChild>
          <Link href="/builds">
            <WrenchIcon /> Builds
            <span className="text-muted-foreground ml-auto text-xs">Members’ cars</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled>
          <UsersIcon /> Clubs
          <span className="ml-auto text-xs">Not available yet</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
