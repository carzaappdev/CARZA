import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMyDealerships } from '@carza/db';
import { FormMessage } from '@/components/auth/fields';
import { AccessKicker, AccessNote, AccessTabs } from '@/components/dealer/access';
import { DealerApplicationForm } from '@/components/dealer/application-form';
import type { FinishProblem } from '@/lib/actions/dealer';
import { getUser } from '@/lib/auth';
import { dealerDraft } from '@/lib/dealer-application';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Create Dealer Account' };

/** Why a saved application couldn't be sent as it was (see finishDealerApplication). Fixed copy only. */
const PROBLEMS: Record<FinishProblem, string> = {
  invalid: 'Some details in your application need another look. Check the form and send it again.',
  zip: 'We don’t recognise that ZIP code. Check it and send your application again.',
  conflict:
    'A dealership with this license has already applied. Check the license number, or contact CARZA if that’s a mistake.',
  limit: 'Too many applications today. Try again tomorrow.',
  failed: 'We couldn’t send your application. Check the form and try again.',
};

/**
 * Create Dealer Account. Signed out, the form also creates the login. Signed in, it applies with the
 * account the person already has. Either way the dealership waits for Carza: nothing here opens
 * Dealer Tools.
 */
export default async function DealerJoinPage({
  searchParams,
}: {
  searchParams: Promise<{ problem?: string | string[] }>;
}) {
  const { problem } = await searchParams;
  const user = await getUser();
  if (user) {
    const memberships = await getMyDealerships(await createClient(), user.id);
    // One open application at a time: show that one instead of a second form.
    if (
      memberships.some(
        (m) => m.role === 'owner' && (m.status === 'pending' || m.status === 'needs_info'),
      )
    )
      redirect('/dealer/application');
  }
  const message =
    typeof problem === 'string' && problem in PROBLEMS
      ? PROBLEMS[problem as FinishProblem]
      : undefined;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker />
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          Join as a dealer.
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          Create a dealer account and submit your dealership for CARZA verification. Access is
          activated only after approval.
        </p>
      </div>
      {user ? (
        <AccessNote>
          You’re signed in as <strong className="break-all">{user.email}</strong>. This application
          will belong to that account.
        </AccessNote>
      ) : (
        <AccessTabs active="join" />
      )}
      {message ? <FormMessage tone="error">{message}</FormMessage> : null}
      {user ? (
        <DealerApplicationForm
          mode="member"
          initial={{ email: user.email ?? '', ...dealerDraft(user) }}
        />
      ) : (
        <DealerApplicationForm mode="account" />
      )}
      {user ? null : (
        <p className="text-muted-foreground text-center text-sm">
          Already approved?{' '}
          <Link href="/dealer/login" className="text-foreground font-semibold hover:underline">
            Log In
          </Link>
        </p>
      )}
    </div>
  );
}
