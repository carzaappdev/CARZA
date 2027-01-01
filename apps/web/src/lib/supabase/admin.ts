import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@carza/db';
import { clientEnv } from '@/env/client';
import { serverEnv } from '@/env/server';

/**
 * Secret-key client. Bypasses RLS, so it's used for these things only: signing an upload URL for a path
 * the user already reserved (as themselves) through reserve_upload, removing a deleted account's own
 * `{user_id}/` files and the photos of the cars it had listed, removing the photos of a car that was
 * removed or deleted (nobody's session may touch them from then on), removing the 3D model files of the
 * collection vehicles a Creator deletes (files the Creator may not touch), moving the files of what
 * Carza takes down into the private `removed-content` bucket, delivering push alerts when the database
 * calls the dispatch route (no user session there), and the waitlist, whose visitors have no account:
 * joining it, and its game's Top 10 (through functions only the server may call), and counting a car's
 * views by people without an account (the same way). The same goes for asking Carza to take down an
 * intimate image, which needs no account, and for what an admin's session can't do about one: finding
 * its copies, clearing a profile's pictures, deleting the held files. And the backup (lib/backup.ts), which
 * no member asks for: listing the files in use, reading them, and putting back what storage has lost.
 * Null when the key isn't configured.
 */
export function createAdminClient(fetch = globalThis.fetch) {
  const key = serverEnv.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient<Database>(clientEnv.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch },
  });
}
