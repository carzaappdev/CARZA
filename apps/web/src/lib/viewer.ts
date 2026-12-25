import 'server-only';
import { cache } from 'react';
import { LEGAL_VERSION } from '@/components/legal/legal';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/** The signed-in user's display info for the app shell, or null when signed out. Cached per request. */
export const getViewer = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  // With one of the member's own listings, if they have any (for `sells` below), and their agreement to
  // our Terms (for `agreed`): ordinary embeds, in the same request.
  const { data: profile, error } = await supabase
    .from('profiles')
    .select(
      `display_name, username, avatar_path, badge, role, creator_at,
        listings!listings_seller_user_id_fkey(id), legal_agreements(version)`,
    )
    .eq('id', user.id)
    .neq('listings.status', 'removed')
    .limit(1, { referencedTable: 'listings' })
    .gte('legal_agreements.version', LEGAL_VERSION)
    .maybeSingle();
  // A sign-up trigger creates the profile, so a missing row is a bug. Log it, but keep the header (and so
  // every page) rendering rather than failing the whole site for this user.
  if (!profile)
    console.error('Profile missing for signed-in user', { userId: user.id, code: error?.code });
  return {
    id: user.id,
    avatarPath: profile?.avatar_path ?? null,
    badge: profile?.badge ?? null,
    displayName: profile?.display_name ?? 'Your account',
    username: profile?.username ?? null,
    isAdmin: profile?.role === 'admin',
    /** An approved Carza Creator: Collections take My Garage's place. */
    isCreator: profile?.creator_at != null,
    /**
     * Has Your listings to go to: selling is for members with Carza's badge, and a member whose
     * badge was taken back still has their cars to look after.
     */
    sells: profile?.badge != null || (profile?.listings.length ?? 0) > 0,
    /** Agreed to the current version of our Terms (not knowing counts as yes: it asks another time). */
    agreed: !profile || profile.legal_agreements.length > 0,
  };
});

export type Viewer = NonNullable<Awaited<ReturnType<typeof getViewer>>>;
