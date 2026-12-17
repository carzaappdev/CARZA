'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { SearchIcon, XIcon } from 'lucide-react';
import { searchHref, type SearchFilters } from '@carza/shared';
import { useOpenCarSearch } from '@/components/marketplace-search/car-search';
import { cn } from '@/lib/utils';

/**
 * The Marketplace's search box, over the Cars list. A tap (or Enter, or Space) opens the search
 * screen, where a car is typed or picked; the box says what the list is searching for now, and its ×
 * takes the words off in one tap.
 */
export function ListingSearch({ filters }: { filters: SearchFilters }) {
  const openSearch = useOpenCarSearch();
  return (
    <div className="relative">
      <button
        type="button"
        onClick={openSearch ?? undefined}
        aria-label={filters.q ? `Search cars: ${filters.q}` : 'Search cars'}
        className="bg-muted/60 focus-visible:ring-ring/50 flex h-12 w-full items-center rounded-full pr-12 pl-11 text-left text-base outline-none focus-visible:ring-[3px]"
      >
        <SearchIcon
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
        />
        <span className={cn('truncate', !filters.q && 'text-muted-foreground')}>
          {filters.q || 'Search make or model'}
        </span>
      </button>
      {filters.q && (
        <Link
          href={searchHref(filters, { q: undefined, page: undefined }) as Route}
          replace
          scroll={false}
          aria-label="Clear search"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <XIcon aria-hidden className="size-5" />
        </Link>
      )}
    </div>
  );
}
