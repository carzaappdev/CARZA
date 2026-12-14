import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { enabledOAuthProviders } from '@/lib/auth-providers';
import { OAuthButtons } from '@/components/auth/oauth-buttons';
import { SignInForm } from '@/components/auth/sign-in-form';
import { readAuthParams, type AuthSearchParams } from '../search-params';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: { searchParams: AuthSearchParams }) {
  const { next, error, tone } = await readAuthParams(searchParams);
  // `next` is a validated same-origin path (safeNextPath).
  if (await getUser()) redirect(next as Route);
  const providers = await enabledOAuthProviders();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground text-sm">
          Sign in to pick up right where you left off.
        </p>
      </div>
      <SignInForm next={next} initialMessage={error ? { tone, text: error } : null} />
      <OAuthButtons next={next} providers={providers} />
      {providers.length > 0 ? (
        <p className="text-muted-foreground -mt-2 text-center text-xs leading-relaxed">
          By continuing with{' '}
          {providers.map((p) => (p === 'google' ? 'Google' : 'Apple')).join(' or ')}, you confirm
          you’re 18 or older and agree to the{' '}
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
      ) : null}
      <p className="text-muted-foreground mt-2 text-center text-sm">
        New to Carza?{' '}
        <Link
          href={{ pathname: '/sign-up', query: { next } }}
          className="text-foreground ml-3 font-semibold underline-offset-4 hover:underline"
        >
          Join Carza
        </Link>
      </p>
    </div>
  );
}
