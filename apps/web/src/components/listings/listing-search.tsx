'use client';

import { SearchIcon } from 'lucide-react';
import type { SearchFilters } from '@carza/shared';
import { useOpenCarSearch } from '@/components/marketplace-search/car-search';
import { cn } from '@/lib/utils';

/**
 * The Marketplace's search box, over the Cars list. A tap (or Enter, or Space) opens the search
 * screen, where a car is typed or picked; the box says what the list is searching for now.
 */
export function ListingSearch({ filters }: { filters: SearchFilters }) {
  const openSearch = useOpenCarSearch();
  return (
    <button
      type="button"
      onClick={openSearch ?? undefined}
      aria-label={filters.q ? `Search cars: ${filters.q}` : 'Search cars'}
      className="bg-muted/60 focus-visible:ring-ring/50 relative flex h-12 w-full items-center rounded-full pr-4 pl-11 text-left text-base outline-none focus-visible:ring-[3px]"
    >
      <SearchIcon
        aria-hidden
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
      />
      <span className={cn('truncate', !filters.q && 'text-muted-foreground')}>
        {filters.q || 'Search make or model'}
      </span>
    </button>
  );
}
