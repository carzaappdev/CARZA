'use client';

import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  createContext,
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
  filtersFromQuery,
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

/** In the address while the screen is open over the list: the words typed in it. */
const FIND = 'find';
/** Marks the history entry the screen added, so that leaving it is a step back, not a new entry. */
const OURS = 'carzaCarSearch';

/** This page's address with the screen open and `text` in its box, or (null) with it closed. */
function address(text: string | null) {
  const url = new URL(location.href);
  if (text === null) url.searchParams.delete(FIND);
  else url.searchParams.set(FIND, text);
  return `${url.pathname}${url.search}` as Route;
}
const rememberTyped = (text: string) => history.replaceState({ [OURS]: true }, '', address(text));
const noChange = () => () => {};

// The recent searches this tab last had, for one account only (a member's id, or "visitor"): coming
// back to the list from a car shows them as they are, not as the page was first drawn.
const latest = new Map<string, RecentSearch[]>();

const OpenSearch = createContext<((event: MouseEvent<HTMLElement>) => void) | null>(null);

/** Opens the search screen. For the Cars list's search box; null anywhere else. */
export const useOpenCarSearch = () => useContext(OpenSearch);

/**
 * The Marketplace's vehicle search screen (the owner's approved design, 2026-12-16) over the Cars
 * list it searches. Open while the address has `find` in it, so Back, Forward, a reload and the tabs
 * all agree on it. The list stays mounted, hidden, while the screen is open, so leaving puts it back
 * exactly as it was: its scroll, its filters, and the focus on the box that opened the screen.
 * Opening adds one entry to the browser's history. Back, Escape and the screen's own way out take it
 * off again; a chosen search takes its place, so Back from the new list goes to the old one.
 */
export function CarSearch({
  account,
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
  /** Whose recent searches these are: a member's id, or "visitor". */
  account: string;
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
  // After hydration only: a page reloaded with the screen open draws the list first, so the server's
  // HTML and the browser's first render agree (the theme included).
  const hydrated = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  const typed = useSearchParams().get(FIND);
  const [recent, setRecent] = useState(() => latest.get(account) ?? kept);
  // The filters sheet's starting point, while it is open over the screen.
  const [draft, setDraft] = useState<Filters | null>(null);
  // The list of all makes is open over the screen.
  const [layer, setLayer] = useState(false);
  // Open while the address says so, and while something is open over it: Back takes that off first.
  const open = (hydrated && typed !== null) || draft !== null || layer;
  const [byKeyboard, setByKeyboard] = useState(false);
  const [pending, startTransition] = useTransition();
  const back = useRef<{ node: HTMLElement; top: number } | null>(null);
  const wasOpen = useRef(false);
  const leaving = useRef(false);
  const now = useRef({ draft, typed });
  useEffect(() => {
    now.current = { draft, typed };
  });

  useLayoutEffect(() => {
    // The app's own header and section tabs step aside while the screen, with its own top bar, is
    // open: back in place before the list's scroll is, or the list would come back shifted by them.
    const html = document.documentElement;
    if (open) html.dataset.vehicleSearch = '';
    if (open && !wasOpen.current) window.scrollTo({ top: 0, behavior: 'instant' });
    if (!open && wasOpen.current) {
      leaving.current = false;
      if (back.current) {
        const { node, top } = back.current;
        window.scrollTo({ top, behavior: 'instant' });
        if (node.isConnected) node.focus({ preventScroll: true });
      } else {
        document.getElementById('results-heading')?.focus({ preventScroll: true });
      }
    }
    if (!open) back.current = null;
    wasOpen.current = open;
    return () => {
      delete html.dataset.vehicleSearch;
    };
  }, [open]);

  // Back takes off what is on top first (the filters, the list of all makes), and the screen stays.
  // Listening for the whole life of the page: Next's own listener re-renders before this one runs.
  useEffect(() => {
    const onPop = () => {
      const makesOpen = document.querySelector<HTMLDialogElement>('.czs dialog[open]');
      if (new URLSearchParams(location.search).has(FIND) || !(now.current.draft || makesOpen)) {
        return;
      }
      makesOpen?.close();
      setDraft(null);
      history.pushState({ [OURS]: true }, '', address(now.current.typed ?? ''));
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  function openSearch(event: MouseEvent<HTMLElement>) {
    event.preventDefault();
    back.current = { node: event.currentTarget, top: window.scrollY };
    // Enter or Space on the box (no pointer) goes straight to typing; a tap shows the screen first.
    setByKeyboard(event.detail === 0);
    history.pushState({ [OURS]: true }, '', address(filters.q ?? ''));
  }

  function close() {
    if (leaving.current) return;
    leaving.current = true;
    // The entry the screen added comes off. One it didn't add (a link with the screen open, or an
    // entry a refresh rewrote) is put back as the list instead, so leaving never leaves the page.
    if ((history.state as Record<string, unknown> | null)?.[OURS]) history.back();
    else router.replace(address(null));
  }

  /** The list for `query`, in place of the screen's entry. The same list just takes the screen away. */
  function go(query: string) {
    const href = searchHref(filtersFromQuery(query));
    if (href === searchHref(filters)) {
      close();
      return;
    }
    back.current = null;
    // The screen stays, saying it is loading, until the new list is here to take its place.
    startTransition(() => router.replace(href as Route));
  }

  function keep(rows: RecentSearch[]) {
    latest.clear();
    latest.set(account, rows);
    setRecent(rows);
    // A member's recent searches go with their account; a visitor's stay in this tab only.
    if (signedIn) void saveRecentSearches(rows);
  }

  function search(intent: SearchIntent) {
    const next = applySearchIntent(filters, intent);
    keep(
      intent.kind === 'recent'
        ? // Run again, a search keeps its name and goes to the top.
          [
            ...recent.filter((row) => row.params === intent.params),
            ...recent.filter((row) => row.params !== intent.params),
          ]
        : rememberSearch(recent, crypto.randomUUID(), next, {
            make: makes.find((make) => make.slug === next.make)?.name,
            model: next.model && next.model === filters.model ? modelName : undefined,
          }),
    );
    go(toSearchQuery(next));
  }

  return (
    <OpenSearch.Provider value={openSearch}>
      {/* A box of its own, not `contents`: Next measures it to bring a new page to the top. */}
      <div hidden={open}>{children}</div>
      {open && (
        <SearchScreen
          theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
          initialText={typed ?? ''}
          focusInput={byKeyboard}
          onLayer={setLayer}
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
                navigate={go}
                onApplied={() => setDraft(null)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </OpenSearch.Provider>
  );
}
