import { z } from 'zod';
import type { BodyStyle } from '../constants/enums';
import { parseSearchFilters, toSearchQuery, type SearchFilters } from '../schemas/search';
import { BODY_STYLE_LABELS } from './format';
import { filterChips } from './search-chips';

// The Marketplace's vehicle search screen (the owner's approved design, 2026-12-16): what it offers
// to tap, what a tap does to the filters the Marketplace already has, and what it remembers of a
// search. Pure, so the phone app can use the same rules. The filters themselves, and how they are
// written in a link, are schemas/search.ts: nothing here knows a filter that file does not.

/** The eight body styles, in the order of the screen's artwork (two columns, four rows). */
export const SEARCH_BODY_STYLES = [
  { label: 'Sedan', values: ['sedan'] },
  { label: 'SUV / Crossover', values: ['suv', 'crossover'] },
  { label: 'Hatchback', values: ['hatchback'] },
  { label: 'Convertible', values: ['convertible'] },
  { label: 'Minivan', values: ['minivan'] },
  { label: 'Pickup Truck', values: ['pickup'] },
  { label: 'Coupe', values: ['coupe'] },
  { label: 'Wagon', values: ['wagon'] },
] as const satisfies readonly { label: string; values: readonly BodyStyle[] }[];

/** The makes with a badge on the screen: the first eight on a phone, all fourteen on a wide one. */
export const SEARCH_POPULAR_MAKES = [
  { slug: 'audi', name: 'Audi' },
  { slug: 'bmw', name: 'BMW' },
  { slug: 'chevrolet', name: 'Chevrolet' },
  { slug: 'dodge', name: 'Dodge' },
  { slug: 'ford', name: 'Ford' },
  { slug: 'gmc', name: 'GMC' },
  { slug: 'honda', name: 'Honda' },
  { slug: 'hyundai', name: 'Hyundai' },
  { slug: 'jeep', name: 'Jeep' },
  { slug: 'kia', name: 'Kia' },
  { slug: 'lexus', name: 'Lexus' },
  { slug: 'mazda', name: 'Mazda' },
  { slug: 'mercedes-benz', name: 'Mercedes-Benz' },
  { slug: 'nissan', name: 'Nissan' },
] as const;

/** What someone chose on the search screen. */
export type SearchIntent =
  | { kind: 'text'; text: string }
  | { kind: 'make'; slug: string }
  | { kind: 'body'; values: readonly BodyStyle[] }
  | { kind: 'recent'; params: string };

/** Where a search looks. A remembered search never keeps these: it is run again from where its owner is now. */
const NO_PLACE = {
  zip: undefined,
  lat: undefined,
  lng: undefined,
  radius: undefined,
  nationwide: undefined,
} satisfies Partial<SearchFilters>;

/**
 * A query string ("make=bmw&body=suv&body=crossover") as filters. Repeated keys are kept as lists, and
 * anything the Marketplace doesn't know is dropped, as in a link.
 */
export function filtersFromQuery(query: string): SearchFilters {
  // Read as URLSearchParams would: this package has no DOM, so the phone app can use it too.
  const lists = new Map<string, string[]>();
  for (const pair of query.replace(/^\?/, '').split('&')) {
    if (!pair) continue;
    const at = pair.indexOf('=');
    const [key, value] = at === -1 ? [pair, ''] : [pair.slice(0, at), pair.slice(at + 1)];
    try {
      const name = decodeURIComponent(key.replace(/\+/g, ' '));
      lists.set(name, [...(lists.get(name) ?? []), decodeURIComponent(value.replace(/\+/g, ' '))]);
    } catch {
      // A broken escape: that one pair is dropped, as a link's is.
    }
  }
  return parseSearchFilters(Object.fromEntries(lists));
}

/**
 * The filters after a choice on the search screen. Everything the choice doesn't speak of stays (the
 * seller, the price, the place, the order), and the list starts again from its first page.
 *
 * - Typed words replace the words there were.
 * - A make replaces the make, and a model of the old make goes with it. A body style replaces the
 *   body styles. Either one takes the typed words off: the choice is the search now.
 * - A remembered search replaces the whole search, and keeps only where the list is looking now.
 */
export function applySearchIntent(current: SearchFilters, intent: SearchIntent): SearchFilters {
  if (intent.kind === 'recent') {
    const { zip, lat, lng, radius, nationwide } = current;
    // Read through the Marketplace's own rules, whatever was stored, and never its place or page.
    const remembered = filtersFromQuery(intent.params);
    return { ...remembered, page: undefined, zip, lat, lng, radius, nationwide };
  }
  const next: SearchFilters = { ...current, page: undefined, q: undefined };
  if (intent.kind === 'text') {
    next.q = intent.text.trim().slice(0, 100) || undefined;
  } else if (intent.kind === 'make') {
    if (next.make !== intent.slug) next.model = undefined;
    next.make = intent.slug;
  } else {
    next.body = intent.values.length ? [...new Set(intent.values)] : undefined;
  }
  // Through the schema once more, so a choice can never write what a link could not hold.
  return filtersFromQuery(toSearchQuery(next));
}

/** What is kept of a search: every filter it can show, and neither its place nor its page. */
export function recentSearchQuery(filters: SearchFilters): string {
  return toSearchQuery(filters, { ...NO_PLACE, page: undefined });
}

/** One remembered search, as the screen lists it. */
export const recentSearchSchema = z.object({
  id: z.string().min(1).max(64),
  /** What it is called in the list: the words typed, or the make, the body style or the first filter. */
  label: z.string().trim().min(1).max(120),
  /** How many more filters it has than its name says ("+ 2 filters"). */
  extraFilters: z.number().int().min(0).max(40),
  /** recentSearchQuery() of the search: room for 100 letters of any alphabet, and every filter. */
  params: z.string().max(2000),
});
export type RecentSearch = z.infer<typeof recentSearchSchema>;

export const RECENT_SEARCHES_MAX = 5;
export const recentSearchesSchema = z.array(recentSearchSchema).max(RECENT_SEARCHES_MAX);

/**
 * A stored list of remembered searches, made safe to show and to run. Whatever is not a search is
 * dropped, each search is read through the Marketplace's own filter rules again, and one that is
 * left with nothing to search for goes too. Never throws: the list is whatever its owner last saved.
 */
export function readRecentSearches(stored: unknown): RecentSearch[] {
  if (!Array.isArray(stored)) return [];
  const rows: RecentSearch[] = [];
  for (const entry of stored) {
    const parsed = recentSearchSchema.safeParse(entry);
    if (!parsed.success) continue;
    const params = recentSearchQuery(filtersFromQuery(parsed.data.params));
    if (!params || rows.some((row) => row.id === parsed.data.id || row.params === params)) continue;
    rows.push({ ...parsed.data, params });
    if (rows.length === RECENT_SEARCHES_MAX) break;
  }
  return rows;
}

/**
 * What a search is called in the list of recent ones, and how many filters it has beyond its name.
 * Null for a search with nothing to remember (no words and no filter: just a place, a page or an
 * order). `names` are the make's and the model's as the catalog writes them.
 */
export function describeSearch(
  filters: SearchFilters,
  names: { make?: string; model?: string } = {},
): Pick<RecentSearch, 'label' | 'extraFilters'> | null {
  const kept = filtersFromQuery(recentSearchQuery(filters));
  // Names only for what the search has: a make's name alone is not a filter.
  const chips = filterChips(kept, {
    make: kept.make ? names.make : undefined,
    model: kept.make && kept.model ? names.model : undefined,
  });
  if (kept.q) return { label: kept.q, extraFilters: chips.length };
  if (kept.make && names.make) {
    const label = [names.make, kept.model ? names.model : undefined].filter(Boolean).join(' ');
    return { label, extraFilters: chips.length - (kept.model && names.model ? 2 : 1) };
  }
  if (kept.body?.length) {
    const picked = [...kept.body].sort().join();
    const tile = SEARCH_BODY_STYLES.find((style) => [...style.values].sort().join() === picked);
    const label = tile?.label ?? kept.body.map((body) => BODY_STYLE_LABELS[body]).join(', ');
    return { label, extraFilters: chips.length - kept.body.length };
  }
  const [first] = chips;
  return first ? { label: first.label, extraFilters: chips.length - 1 } : null;
}

/**
 * The list of recent searches after one more: newest first, the same search never twice, five at
 * most. A search with nothing to remember leaves the list as it was.
 */
export function rememberSearch(
  rows: readonly RecentSearch[],
  id: string,
  filters: SearchFilters,
  names: { make?: string; model?: string } = {},
): RecentSearch[] {
  const described = describeSearch(filters, names);
  // A search the list could not keep (none of these can be, from the screen) leaves it as it was.
  const row = recentSearchSchema.safeParse({
    id,
    ...described,
    params: recentSearchQuery(filters),
  });
  if (!described || !row.success) return [...rows];
  const kept = row.data;
  return [kept, ...rows.filter((r) => r.id !== id && r.params !== kept.params)].slice(
    0,
    RECENT_SEARCHES_MAX,
  );
}
