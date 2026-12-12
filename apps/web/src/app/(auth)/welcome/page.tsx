import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getGarage } from '@carza/db';
import { favoriteBrandsSchema, interestsSchema } from '@carza/shared';
import { WelcomeFlow } from '@/components/onboarding/welcome-flow';
import { requireUser } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { dealerDraft } from '@/lib/dealer-application';
import { INVITE_COOKIE, validUsername } from '@/lib/invites';
import { shopDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Welcome' };

/**
 * First-run setup: your username (if you haven't chosen one), what brings you here, favourite brands,
 * where you drive, what you drive, who to follow. Every step can be skipped.
 */
export default async function WelcomePage() {
  const user = await requireUser('/welcome');
  // Came from Create Dealer, Service or Parts Account: the saved application is sent first. Member
  // setup can wait.
  if (dealerDraft(user)) redirect('/dealer');
  if (shopDraft(user, 'service')) redirect('/service-shop');
  if (shopDraft(user, 'parts')) redirect('/parts-shop');
  const supabase = await createClient();
  const { data: home } = await supabase
    .from('profile_private')
    .select('postal_code, onboarded_at')
    .eq('user_id', user.id)
    .maybeSingle();
  // Setup is a one-time thing: once it's done (or skipped through), go to the feed.
  if (home?.onboarded_at) redirect('/');
  // Came from an invite link: follow whoever sent it (only works once, in an account's first week).
  const ref = (await cookies()).get(INVITE_COOKIE)?.value;
  if (ref && validUsername(ref)) await supabase.rpc('accept_invite', { p_username: ref });
  const [garage, catalog, { data: profile }] = await Promise.all([
    getGarage(supabase, user.id),
    getCatalog(),
    supabase.from('profiles').select('username').eq('id', user.id).single(),
  ]);
  const saved = user.user_metadata;
  // `username` here is the one the member chose, kept with the account by the Join form or by setup.
  // It is only ever compared, never shown: Settings can change the real one later. Anyone whose
  // username is not the one they chose (joined with Google or Apple, or it was taken as they asked
  // for it) is offered the choice first.
  const chosen = typeof saved.username === 'string' && saved.username === profile?.username;
  return (
    <WelcomeFlow
      username={chosen ? null : (profile?.username ?? null)}
      garage={garage}
      catalog={catalog}
      postalCode={home?.postal_code ?? ''}
      interests={interestsSchema.safeParse(saved.interests).data ?? []}
      favoriteBrands={favoriteBrandsSchema.safeParse(saved.favorite_brands).data ?? []}
    />
  );
}
