import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LockIcon, ShieldCheckIcon } from 'lucide-react';
import { SignInForm } from '@/components/auth/sign-in-form';
import { AccessKicker, AccessNote, AccessTabs } from '@/components/dealer/access';
import { getUser } from '@/lib/auth';
import { BUSINESS_DOORS, type BusinessDoor } from '@/lib/business-doors';
import { readAuthParams, type AuthSearchParams } from '@/app/(auth)/search-params';

const COPY = { email: 'Business email', emailPlaceholder: 'you@business.com', submit: 'Log In' };

/**
 * A business login: Dealer Login, Service Login or Parts Login. The form is the members' sign-in with
 * business wording: one account system, one password check, the same neutral "that email and password
 * don't match" for every failure. Logging in grants nothing by itself. The door's front page then
 * works out, from the database, whether this person belongs to a business Carza has approved for that
 * kind, and only then opens its tools.
 */
export async function BusinessLogin({
  door,
  searchParams,
}: {
  door: BusinessDoor;
  searchParams: AuthSearchParams;
}) {
  const d = BUSINESS_DOORS[door];
  const { next, error, tone } = await readAuthParams(searchParams);
  if (await getUser()) redirect(d.area as Route);
  // Back to where they were headed inside the business area; otherwise through the front door, which
  // shows the welcome on the way to the dashboard.
  const after = next.startsWith('/dealer/') ? next : `${d.area}?welcome=1`;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>{`Carza / ${d.name} access`}</AccessKicker>
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          {d.headline[0]}
          <br />
          {d.headline[1]}
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">{d.pitch}</p>
      </div>
      <AccessTabs active="login" door={door} />
      <p className="text-muted-foreground flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
        <LockIcon className="size-4" aria-hidden /> {d.lock}
      </p>
      <SignInForm
        prefill
        next={after}
        initialMessage={error ? { tone, text: error } : null}
        copy={door === 'dealer' ? { ...COPY, emailPlaceholder: 'you@dealership.com' } : COPY}
      />
      <AccessNote className="flex gap-3">
        <ShieldCheckIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
        <span>
          <strong className="block">{d.verified}</strong>
          <span className="text-muted-foreground">{d.who}</span>
        </span>
      </AccessNote>
      <p className="text-muted-foreground text-center text-sm">
        {d.newcomer} Select{' '}
        <Link
          href={`${d.area}/join` as Route}
          className="text-foreground font-semibold hover:underline"
        >
          {d.join}
        </Link>{' '}
        to apply for approval.
      </p>
    </div>
  );
}
