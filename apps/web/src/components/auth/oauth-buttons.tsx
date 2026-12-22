'use client';

import Link from 'next/link';
import { useState } from 'react';
import { authErrorMessage } from '@carza/shared';
import { rememberChoice } from '@/lib/keep-signed-in';
import { createClient } from '@/lib/supabase/browser';
import { FormMessage } from './fields';
import { AppleIcon, GoogleIcon } from './provider-icons';

// Outlined to match the rest of the account screens; each keeps its provider's logo.
const PROVIDERS = [
  { id: 'apple', label: 'Continue with Apple', Icon: AppleIcon },
  { id: 'google', label: 'Continue with Google', Icon: GoogleIcon },
] as const;

/**
 * Renders only the providers switched on in Supabase (see enabledOAuthProviders); nothing if none are.
 * `keep`: the sign-in form's "Keep me signed in", which counts for Google and Apple too.
 */
export function OAuthButtons({
  next,
  providers,
  keep,
}: {
  next: string;
  providers: readonly (typeof PROVIDERS)[number]['id'][];
  keep: boolean;
}) {
  const shown = PROVIDERS.filter((p) => providers.includes(p.id));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function signIn(provider: (typeof PROVIDERS)[number]['id']) {
    setPending(provider);
    setError(null);
    rememberChoice(keep);
    const { error } = await createClient().auth.signInWithOAuth({
      provider,
      // `next` is already validated by safeNextPath on the server; the callback re-validates it.
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      rememberChoice(true); // a failed attempt leaves no choice behind
      setError(authErrorMessage(error.code));
      setPending(null);
    }
  }

  if (!shown.length) return null;

  return (
    <>
      <div className="text-muted-foreground flex items-center gap-3 text-xs tracking-wider uppercase">
        <span className="bg-border h-px flex-1" />
        or
        <span className="bg-border h-px flex-1" />
      </div>
      <div className="flex flex-col gap-3">
        {shown.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={pending !== null}
            onClick={() => signIn(p.id)}
            className="border-input hover:border-foreground/40 focus-visible:ring-ring/50 flex h-11 items-center justify-center gap-2.5 rounded-full border px-4 text-sm font-semibold transition outline-none focus-visible:ring-[3px] disabled:opacity-60"
          >
            <p.Icon />
            <span>{pending === p.id ? 'Redirecting…' : p.label}</span>
          </button>
        ))}
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      </div>
      {/* Joining through Google or Apple skips Join's own box, so the same agreement is said here. */}
      <p className="text-muted-foreground -mt-2 text-center text-xs leading-relaxed">
        By continuing with {shown.map((p) => (p.id === 'google' ? 'Google' : 'Apple')).join(' or ')}
        , you confirm you’re 18 or older and agree to the{' '}
        <Link href="/terms" className="text-foreground underline underline-offset-4">
          Terms
        </Link>
        , the{' '}
        <Link href="/privacy" className="text-foreground underline underline-offset-4">
          Privacy Policy
        </Link>{' '}
        and the{' '}
        <Link href="/guidelines" className="text-foreground underline underline-offset-4">
          Community Guidelines
        </Link>
        .
      </p>
    </>
  );
}
