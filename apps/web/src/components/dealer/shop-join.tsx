import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMyBusinesses } from '@carza/db';
import { hasOpenApplicationFor } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { AccessKicker, AccessNote, AccessTabs } from '@/components/dealer/access';
import type { ShopKind } from '@carza/shared';
import { ShopApplicationForm } from '@/components/dealer/shop-application-form';
import type { FinishProblem } from '@/lib/actions/shop';
import { getUser } from '@/lib/auth';
import { BUSINESS_DOORS } from '@/lib/business-doors';
import { shopDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

const COPY: Record<ShopKind, { application: string; headline: string; pitch: string }> = {
  service: {
    application: 'a service shop application',
    headline: 'List your shop.',
    pitch:
      'Create a service account and submit your shop for CARZA verification. Your listing goes live only after approval.',
  },
  parts: {
    application: 'a parts shop application',
    headline: 'List your parts.',
    pitch:
      'Create a parts account and submit your business for CARZA verification. Your shop page and your prices go live only after approval.',
  },
};

/** Why a saved application couldn't be sent as it was (see the finish actions). Fixed copy only. */
const problems = (application: string): Record<FinishProblem, string> => ({
  invalid: 'Some details in your application need another look. Check the form and send it again.',
  zip: 'We don’t recognise that ZIP code. Check it and send your application again.',
  conflict: `You already have ${application} in review. Open it to see where it stands.`,
  limit: 'Too many applications today. Try again tomorrow.',
  failed: 'We couldn’t send your application. Check the form and try again.',
});

/**
 * Create Service Account, or Create Parts Account. Signed out, the form also creates the login. Signed
 * in, it applies with the account the person already has. Either way the shop waits for Carza: nothing
 * here makes it public or opens its tools.
 */
export async function ShopJoin({
  kind,
  searchParams,
}: {
  kind: ShopKind;
  searchParams: Promise<{ problem?: string | string[] }>;
}) {
  const { area, name } = BUSINESS_DOORS[kind];
  const copy = COPY[kind];
  const { problem } = await searchParams;
  const user = await getUser();
  if (user) {
    const businesses = await getMyBusinesses(await createClient(), user.id);
    // One open application at a time: show that one instead of a second form.
    if (hasOpenApplicationFor(businesses, kind)) redirect(`${area}/application` as Route);
  }
  const PROBLEMS = problems(copy.application);
  const message =
    typeof problem === 'string' && problem in PROBLEMS
      ? PROBLEMS[problem as FinishProblem]
      : undefined;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>{`Carza / ${name} access`}</AccessKicker>
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          {copy.headline}
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">{copy.pitch}</p>
      </div>
      {user ? (
        <AccessNote>
          You’re signed in as <strong className="break-all">{user.email}</strong>. This application
          will belong to that account.
        </AccessNote>
      ) : (
        <AccessTabs active="join" door={kind} />
      )}
      {message ? <FormMessage tone="error">{message}</FormMessage> : null}
      {user ? (
        <ShopApplicationForm
          kind={kind}
          mode="member"
          initial={{ email: user.email ?? '', ...shopDraft(user, kind) }}
        />
      ) : (
        <ShopApplicationForm kind={kind} mode="account" />
      )}
      {user ? null : (
        <p className="text-muted-foreground text-center text-sm">
          Already approved?{' '}
          <Link
            href={`${area}/login` as Route}
            className="text-foreground font-semibold hover:underline"
          >
            Log In
          </Link>
        </p>
      )}
    </div>
  );
}
