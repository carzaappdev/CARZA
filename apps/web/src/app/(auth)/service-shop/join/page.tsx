import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMyBusinesses } from '@carza/db';
import { hasOpenApplicationFor } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { AccessKicker, AccessNote, AccessTabs } from '@/components/dealer/access';
import { ServiceApplicationForm } from '@/components/dealer/service-application-form';
import type { FinishProblem } from '@/lib/actions/shop';
import { getUser } from '@/lib/auth';
import { serviceDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Create Service Account' };

/** Why a saved application couldn't be sent as it was (see finishServiceApplication). Fixed copy only. */
const PROBLEMS: Record<FinishProblem, string> = {
  invalid: 'Some details in your application need another look. Check the form and send it again.',
  zip: 'We don’t recognise that ZIP code. Check it and send your application again.',
  conflict:
    'You already have a service shop application in review. Open it to see where it stands.',
  limit: 'Too many applications today. Try again tomorrow.',
  failed: 'We couldn’t send your application. Check the form and try again.',
};

/**
 * Create Service Account. Signed out, the form also creates the login. Signed in, it applies with the
 * account the person already has. Either way the shop waits for Carza: nothing here lists it or opens
 * Service Tools.
 */
export default async function ServiceJoinPage({
  searchParams,
}: {
  searchParams: Promise<{ problem?: string | string[] }>;
}) {
  const { problem } = await searchParams;
  const user = await getUser();
  if (user) {
    const businesses = await getMyBusinesses(await createClient(), user.id);
    // One open application at a time: show that one instead of a second form.
    if (hasOpenApplicationFor(businesses, 'service')) redirect('/service-shop/application');
  }
  const message =
    typeof problem === 'string' && problem in PROBLEMS
      ? PROBLEMS[problem as FinishProblem]
      : undefined;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>Carza / Service access</AccessKicker>
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          List your shop.
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          Create a service account and submit your shop for CARZA verification. Your listing goes
          live only after approval.
        </p>
      </div>
      {user ? (
        <AccessNote>
          You’re signed in as <strong className="break-all">{user.email}</strong>. This application
          will belong to that account.
        </AccessNote>
      ) : (
        <AccessTabs active="join" door="service" />
      )}
      {message ? <FormMessage tone="error">{message}</FormMessage> : null}
      {user ? (
        <ServiceApplicationForm
          mode="member"
          initial={{ email: user.email ?? '', ...serviceDraft(user) }}
        />
      ) : (
        <ServiceApplicationForm mode="account" />
      )}
      {user ? null : (
        <p className="text-muted-foreground text-center text-sm">
          Already approved?{' '}
          <Link
            href="/service-shop/login"
            className="text-foreground font-semibold hover:underline"
          >
            Log In
          </Link>
        </p>
      )}
    </div>
  );
}
