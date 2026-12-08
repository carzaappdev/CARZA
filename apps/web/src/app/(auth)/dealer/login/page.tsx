import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LockIcon, ShieldCheckIcon } from 'lucide-react';
import { SignInForm } from '@/components/auth/sign-in-form';
import { AccessKicker, AccessNote, AccessTabs } from '@/components/dealer/access';
import { getUser } from '@/lib/auth';
import { readAuthParams, type AuthSearchParams } from '../../search-params';

export const metadata: Metadata = { title: 'Dealer Login' };

const COPY = { email: 'Business email', emailPlaceholder: 'you@dealership.com', submit: 'Log In' };

/**
 * Dealer Login. The form is the members' sign-in with dealer wording: one account system, one password
 * check, the same neutral "that email and password don't match" for every failure. Logging in grants
 * nothing by itself. /dealer then works out, from the database, whether this person belongs to a
 * dealership Carza has approved, and only then opens Dealer Tools.
 */
export default async function DealerLoginPage({
  searchParams,
}: {
  searchParams: AuthSearchParams;
}) {
  const { next, error, tone } = await readAuthParams(searchParams);
  if (await getUser()) redirect('/dealer');
  // Back to where they were headed inside the dealer area; otherwise through the front door, which
  // shows the welcome on the way to the dashboard.
  const after = next.startsWith('/dealer/') ? next : '/dealer?welcome=1';
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker />
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          Your dealership.
          <br />
          Your CARZA.
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          The tools for extraordinary inventory, all in one place. Exclusive access for
          CARZA-approved dealerships.
        </p>
      </div>
      <AccessTabs active="login" />
      <p className="text-muted-foreground flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
        <LockIcon className="size-4" aria-hidden /> Authorized dealer log in
      </p>
      <SignInForm next={after} initialMessage={error ? { tone, text: error } : null} copy={COPY} />
      <AccessNote className="flex gap-3">
        <ShieldCheckIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
        <span>
          <strong className="block">Verified dealership access</strong>
          <span className="text-muted-foreground">
            Only dealerships approved by CARZA and employees with active, authorized memberships can
            access Dealer Tools.
          </span>
        </span>
      </AccessNote>
      <p className="text-muted-foreground text-center text-sm">
        New dealership? Select{' '}
        <Link href="/dealer/join" className="text-foreground font-semibold hover:underline">
          Create Dealer Account
        </Link>{' '}
        to apply for approval.
      </p>
    </div>
  );
}
