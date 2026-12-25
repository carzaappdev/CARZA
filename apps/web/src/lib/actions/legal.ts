'use server';

import { fail, ok, type ActionResult } from '@carza/shared';
import { LEGAL_VERSION } from '@/components/legal/legal';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/** Records that the signed-in member agrees to the version of our Terms they were shown. */
export async function agreeToTerms(version: unknown): Promise<ActionResult<null>> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  // A page open since before a newer version: nobody agrees to one they weren't shown.
  if (version !== LEGAL_VERSION)
    return fail('CONFLICT', 'These changed again. Reload the page to see them.');
  const { error } = await (
    await createClient()
  )
    .from('legal_agreements')
    .upsert({ version: LEGAL_VERSION }, { ignoreDuplicates: true });
  if (error) {
    console.error('agreeToTerms failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save it. Try again.');
  }
  return ok(null);
}
