'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  applySearchIntent,
  rememberSearch,
  searchHref,
  toSearchQuery,
  type RecentSearch,
  type SearchFilters as Filters,
  type SearchIntent,
} from '@carza/shared';
import { SearchFilters } from '@/components/listings/search-filters';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { saveRecentSearches } from '@/lib/actions/vehicle-search';
import { LiveMatches } from './live-matches';
import { SearchScreen } from './search-screen';

type Option = { slug: string; name: string };

/**
 * What the search screen keeps in the browser's history entry it adds when it opens: the words in
 * its box, so that coming back to that entry (from a car, or with Forward) opens it again.
 */
const ENTRY = 'carzaCarSearch';
const typedIn = (state: unknown) => {
  const value = (state as Record<string, unknown> | null)?.[ENTRY];
  return typeof value === 'string' ? value : null;
};
const rememberTyped = (text: string) =>
  history.replaceState({ ...(history.state as object), [ENTRY]: text }, '');
const onHistory = (change: () => void) => {
  addEventListener('popstate', change);
  return () => removeEventListener('popstate', change);
};

const OpenSearch = createContext<((event: MouseEvent<HTMLElement>) => void) | null>(null);

/** Opens the search screen. For the Cars list's search box; null anywhere else. */
export const useOpenCarSearch = () => useContext(OpenSearch);

/**
 * The Marketplace's vehicle search screen (the owner's approved design, 2026-12-16) over the Cars
 * list it searches. The list stays mounted, hidden, while the screen is open, so leaving puts it back
 * exactly as it was: its scroll, its filters, and the focus on the box that opened the screen.
 * Opening adds one entry to the browser's history. Back, Escape and the screen's own way out take it
 * off again; a chosen search takes its place, so Back from the new list goes to the old one.
 */
export function CarSearch({
  filters,
  makes,
  models,
  modelName,
  place,
  near,
  filterCount,
  signedIn,
  recent: kept,
  children,
}: {
  /** What the list shows now. */
  filters: Filters;
  makes: Option[];
  /** The models of the list's make, for the filters. */
  models: Option[];
  modelName?: string;
  place?: string;
  near?: string;
  filterCount: number;
  signedIn: boolean;
  /** The member's recent searches, as kept with their account. */
  recent: RecentSearch[];
  children: ReactNode;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  // What the screen's box held when it opened, or null while it is closed: as this page chose, or
  // (undefined) as the browser's history entry says, coming back to it from a car, a reload or Forward.
  const [chosen, setChosen] = useState<string | null>();
  const inHistory = useSyncExternalStore(
    onHistory,
    () => typedIn(history.state),
    () => null,
  );
  const typed = chosen === undefined ? inHistory : chosen;
  const [recent, setRecent] = useState(kept);
  // The filters sheet's starting point, while it is open over the screen.
  const [draft, setDraft] = useState<Filters | null>(null);
  const [pending, startTransition] = useTransition();
  const back = useRef<{ node: HTMLElement; top: number } | null>(null);
  const wasOpen = useRef(false);
  const open = typed !== null;

  useEffect(() => {
    const onPop = () => {
      // Back takes off what is on top first (the filters, the list of all makes), then the screen.
      const makesOpen = document.querySelector<HTMLDialogElement>('.czs dialog[open]');
      if (typed !== null && typedIn(history.state) === null && (draft || makesOpen)) {
        makesOpen?.close();
        setDraft(null);
        history.pushState({ [ENTRY]: typed }, '');
        setChosen(typed);
        return;
      }
      setChosen(undefined);
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, [typed, draft]);

  useLayoutEffect(() => {
    // The app's own header and section tabs step aside while the screen, with its own top bar, is
    // open: back in place before the list's scroll is, or the list would come back shifted by them.
    const html = document.documentElement;
    if (open) html.dataset.vehicleSearch = '';
    if (open && !wasOpen.current) window.scrollTo({ top: 0, behavior: 'instant' });
    if (!open && wasOpen.current && back.current) {
      const { node, top } = back.current;
      window.scrollTo({ top, behavior: 'instant' });
      if (node.isConnected) node.focus({ preventScroll: true });
    }
    if (!open) back.current = null;
    wasOpen.current = open;
    return () => {
      delete html.dataset.vehicleSearch;
    };
  }, [open]);

  const openSearch = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      back.current = { node: event.currentTarget, top: window.scrollY };
      const text = filters.q ?? '';
      history.pushState({ [ENTRY]: text }, '');
      setChosen(text);
    },
    [filters.q],
  );

  function close() {
    if (typedIn(history.state) !== null) history.back();
    else setChosen(null);
  }

  function keep(rows: RecentSearch[]) {
    setRecent(rows);
    // A member's recent searches go with their account; a visitor's stay on this page only.
    if (signedIn) void saveRecentSearches(rows);
  }

  function search(intent: SearchIntent) {
    const next = applySearchIntent(filters, intent);
    keep(
      rememberSearch(recent, crypto.randomUUID(), next, {
        make: makes.find((make) => make.slug === next.make)?.name,
        model: next.model && next.model === filters.model ? modelName : undefined,
      }),
    );
    // The new list starts at its top, not where the old one was.
    back.current = null;
    // The screen stays, saying it is loading, until the new list is here to take its place.
    startTransition(() => {
      router.replace(searchHref(next) as Route);
      setChosen(null);
    });
  }

  return (
    <OpenSearch.Provider value={openSearch}>
      <div hidden={open} className="contents">
        {children}
      </div>
      {typed !== null && (
        <SearchScreen
          theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
          initialText={typed}
          makes={makes}
          recent={recent}
          filterCount={filterCount}
          place={place}
          pending={pending}
          onRecentChange={keep}
          onSearch={search}
          onFilters={(text) => setDraft(applySearchIntent(filters, { kind: 'text', text }))}
          onSaved={(text) => {
            rememberTyped(text);
            router.push('/account/saved');
          }}
          onTheme={setTheme}
          onClose={close}
          renderMatches={(text) => (
            <LiveMatches
              query={toSearchQuery(applySearchIntent(filters, { kind: 'text', text }))}
              text={text}
              filtered={filterCount > 0}
              signedIn={signedIn}
              onShowAll={() => search({ kind: 'text', text })}
              onOpenCar={() => rememberTyped(text)}
            />
          )}
        />
      )}
      <Sheet open={draft !== null} onOpenChange={(isOpen) => !isOpen && setDraft(null)}>
        <SheetContent
          side="right"
          aria-describedby={undefined}
          className="w-full max-w-md gap-0 overflow-y-auto p-0"
        >
          <div className="bg-background sticky top-0 border-b px-5 py-4">
            <SheetTitle className="text-lg">Filters</SheetTitle>
          </div>
          <div className="px-5">
            {draft && (
              <SearchFilters
                filters={draft}
                makes={makes}
                models={models}
                near={near}
                autoApply={false}
                idPrefix="s"
                replace
                onApplied={() => {
                  back.current = null;
                  setDraft(null);
                  setChosen(null);
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </OpenSearch.Provider>
  );
}
