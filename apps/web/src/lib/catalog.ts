import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { getVehicleCatalog, type Database } from '@carza/db';
import { clientEnv } from '@/env/client';

/**
 * The make/model catalog. It's public reference data that only changes with a migration, so it's cached
 * across requests (one hour) and read with a cookie-less anonymous client.
 * The stamp in the cache key is the last migration that changed the catalog: bump it with the next one,
 * so new makes are offered the moment the code that needs them is deployed, not up to an hour later.
 */
export const getCatalog = unstable_cache(
  async () =>
    getVehicleCatalog(
      createClient<Database>(
        clientEnv.NEXT_PUBLIC_SUPABASE_URL,
        clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } },
      ),
    ),
  ['vehicle-catalog', '20261212085608'],
  { revalidate: 3600 },
);
