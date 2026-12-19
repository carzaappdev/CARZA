import type { User } from '@supabase/supabase-js';
import { getPostalCode, searchListings, type TypedClient } from '@carza/db';
import { toSearchArgs, type SearchFilters } from '@carza/shared';
import { getCatalog } from '@/lib/catalog';
import { ownPlace } from '@/lib/near';

/**
 * A Marketplace car search, made ready to run: the make, model and ZIP code it names looked up (an
 * unknown one is dropped rather than matching nothing), and the place the list is kept near. Used by
 * the Cars page and by the matches its search screen shows while someone types, so both find the same.
 */
export async function resolveListingSearch(
  supabase: TypedClient,
  filters: SearchFilters,
  user: User | null,
) {
  const { makes, models } = await getCatalog();
  const make = makes.find((m) => m.slug === filters.make);
  const makeModels = make ? models.filter((m) => m.make_id === make.id) : [];
  const model = makeModels.find((m) => m.slug === filters.model);
  const postal = filters.zip ? await getPostalCode(supabase, filters.zip) : null;
  const coords = filters.lat !== undefined && filters.lng !== undefined;
  // Local first, nationwide as an option (Mahdy, 2026-12-12). `home` is the viewer's own place, looked
  // up only when the link names none (a ZIP code we don't know still counts as naming one: that link
  // lists everywhere and says so). `local` is the place the list is kept near: `home`, unless the
  // link says "nationwide".
  const named = filters.zip !== undefined || coords;
  const viewer = named ? null : user;
  const home = named ? null : await ownPlace(supabase, viewer?.id ?? null);
  const local = filters.nationwide ? null : home;
  const located = postal !== null || coords || local !== null;
  // Unknown slugs and ZIP codes are dropped rather than matching nothing; "closest first" needs a location.
  const applied: SearchFilters = {
    ...filters,
    make: make?.slug,
    model: model?.slug,
    zip: postal?.code,
    sort: filters.sort === 'distance' && !located ? undefined : filters.sort,
  };
  const place = postal
    ? postal.city
      ? `${postal.city}, ${postal.region} ${postal.code}`
      : postal.code
    : coords
      ? 'your location'
      : undefined;
  return { filters, applied, makes, makeModels, make, model, postal, place, viewer, home, local };
}

/**
 * One page of the cars a resolved search finds (`limit` of them from the first, when given). Nothing
 * near the viewer's own place (not just nothing on this page of it): the same search everywhere
 * instead, with `nothingNear` set so a line can say so, and the Marketplace is never empty where Carza
 * has no dealer yet. If that finds nothing either, the list stays local and has no matches.
 */
export async function findListings(
  supabase: TypedClient,
  { applied, make, model, postal, local }: Awaited<ReturnType<typeof resolveListingSearch>>,
  limit?: number,
) {
  const args = (origin: { lat: number; lng: number } | undefined) => ({
    ...toSearchArgs(applied, { makeId: make?.id, modelId: model?.id, origin }),
    ...(limit ? { p_limit: limit, p_offset: 0 } : {}),
  });
  const asked = await searchListings(supabase, args(postal ?? local?.origin));
  if (local && asked.rows.length === 0) {
    // No rows and no total: a page past the end of the local list, so ask how long that list is.
    const nearbyTotal =
      asked.total ??
      (await searchListings(supabase, { ...args(local.origin), p_offset: 0, p_limit: 1 })).total;
    if (nearbyTotal === 0) {
      const everywhere = await searchListings(supabase, args(undefined));
      if (everywhere.rows.length > 0) return { ...everywhere, nothingNear: true };
    }
  }
  return { ...asked, nothingNear: false };
}
