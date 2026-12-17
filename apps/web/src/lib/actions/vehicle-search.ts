'use server';

import { saveRecentVehicleSearches } from '@carza/db';
import {
  fail,
  ok,
  readRecentSearches,
  recentSearchesSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/**
 * Keeps the signed-in member's recent car searches with their account: the list the Marketplace's
 * search screen shows, newest first, five at most. The screen sends the whole list after each change
 * (a search, a removal, "Clear all", "Undo").
 */
export async function saveRecentSearches(input: unknown): Promise<ActionResult<null>> {
  const parsed = recentSearchesSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to keep your searches.');
  const supabase = await createClient();
  try {
    // Kept as it is shown: read through the Marketplace's own filter rules first.
    await saveRecentVehicleSearches(supabase, user.id, readRecentSearches(parsed.data));
    return ok(null);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'CZ429') return fail('RATE_LIMITED', 'Too many searches kept at once.');
    console.error('saveRecentSearches failed', { code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t keep your recent searches.');
  }
}
