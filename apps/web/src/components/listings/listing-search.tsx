'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useTransition } from 'react';
import { Loader2Icon, SearchIcon, XIcon } from 'lucide-react';
import { searchHref, toSearchQuery, type SearchFilters } from '@carza/shared';

/**
 * The Marketplace search box: type a car ("Range Rover", "911 turbo", "hellcat") and the list under it
 * narrows to that car as you type. A plain GET form to /search, so it works without JavaScript too.
 */
export function ListingSearch({ filters }: { filters: SearchFilters }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The filters the page shows now. A search starts a moment after the letter that asked for it, and
  // by then they may not be the ones that letter was typed over.
  const shown = useRef(filters);
  // The search last asked for, so asking again (Enter after a pause, leaving the box) fetches nothing.
  const asked = useRef(filters.q);
  const [pending, startTransition] = useTransition();

  const show = useCallback(
    (typed: string) => {
      clearTimeout(timer.current);
      const q = typed.trim() || undefined;
      if (q === asked.current) return;
      asked.current = q;
      startTransition(() => {
        router.replace(searchHref(shown.current, { q, page: undefined }) as Route, {
          scroll: false,
        });
      });
    },
    [router],
  );

  // A page arrived (`filters` is a new object with every one), from this box or from anything else.
  useEffect(() => {
    const sent = asked.current;
    const before = shown.current;
    shown.current = filters;
    asked.current = filters.q;
    // Other filters, and still the search the last page had, while this box had asked for another:
    // a filter or the order was changed before that search came back, and its page took the
    // search's place. Ask again, over the new filters, for what the box holds now, so what was typed
    // is not lost.
    if (sent !== before.q && filters.q === before.q && searchHref(filters) !== searchHref(before)) {
      show(input.current?.value ?? sent ?? '');
      return;
    }
    // Otherwise the box says what the page shows, unless the buyer is typing in it.
    const box = input.current;
    if (box && document.activeElement !== box) box.value = filters.q ?? '';
  }, [filters, show]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const others = [
    ...new URLSearchParams(toSearchQuery(filters, { q: undefined, page: undefined })),
  ];

  return (
    <form
      action="/search"
      method="get"
      role="search"
      aria-label="Search cars"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        show(input.current?.value ?? '');
        // On a phone, put the keyboard away so the cars are in view.
        if (matchMedia('(pointer: coarse)').matches) input.current?.blur();
      }}
    >
      {/* Without JavaScript the form is sent as it is: carry the other filters along. */}
      {others.map(([name, value]) => (
        <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
      ))}
      <label htmlFor="car-search" className="sr-only">
        Search cars by make or model
      </label>
      {pending ? (
        <Loader2Icon
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 animate-spin"
        />
      ) : (
        <SearchIcon
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
        />
      )}
      <input
        ref={input}
        id="car-search"
        name="q"
        type="search"
        defaultValue={filters.q ?? ''}
        maxLength={100}
        placeholder="Search make or model"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="peer bg-muted/60 focus-visible:ring-ring/50 h-12 w-full rounded-full pr-12 pl-11 text-base outline-none focus-visible:ring-[3px] [&::-webkit-search-cancel-button]:hidden"
        onChange={(e) => {
          const typed = e.target.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => show(typed), 300);
        }}
        // Leaving the box searches now and not a moment later: a tap on a car or a link comes after
        // this, so it is the tap that decides where the buyer ends up.
        onBlur={(e) => show(e.target.value)}
      />
      <button
        type="button"
        aria-label="Clear search"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-full outline-none peer-placeholder-shown:hidden focus-visible:ring-[3px]"
        onClick={() => {
          if (!input.current) return;
          input.current.value = '';
          input.current.focus();
          show('');
        }}
      >
        <XIcon aria-hidden className="size-5" />
      </button>
    </form>
  );
}
