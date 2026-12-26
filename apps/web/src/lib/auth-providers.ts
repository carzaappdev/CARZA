import 'server-only';
import { clientEnv } from '@/env/client';
import { inIphoneApp } from '@/lib/in-iphone-app';

export type OAuthProvider = 'google' | 'apple';
const ALL: OAuthProvider[] = ['google', 'apple'];

/**
 * The social sign-in options to show. In the iPhone app Google comes only together with Apple: Apple's
 * rules for apps (4.8) ask for a way in that keeps the member's email address to themselves.
 */
export async function enabledOAuthProviders(): Promise<OAuthProvider[]> {
  const on = await switchedOn();
  return on.includes('apple') || !(await inIphoneApp()) ? on : [];
}

/**
 * Social sign-in options that are switched on in Supabase Auth, so we never show a button that ends on
 * Supabase's raw "provider is not enabled" JSON. Reads the public settings endpoint (no secrets) and
 * caches it for 5 minutes, so enabling a provider in the dashboard shows its button shortly after.
 * If the lookup fails we show every option rather than hide a working one.
 */
async function switchedOn(): Promise<OAuthProvider[]> {
  try {
    const res = await fetch(`${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return ALL;
    const body = (await res.json()) as { external?: Partial<Record<string, boolean>> };
    return ALL.filter((p) => body.external?.[p] === true);
  } catch {
    return ALL;
  }
}
