import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRightIcon } from 'lucide-react';
import { getDealershipSettings, getMyBusinesses } from '@carza/db';
import {
  canAddShop,
  hasOpenApplicationFor,
  siteLabel,
  type BusinessMembership,
  type ShopKind,
} from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { AccessKicker, AccessNote, AccessPanel, AccessTabs } from '@/components/dealer/access';
import { ShopApplicationForm } from '@/components/dealer/shop-application-form';
import type { FinishProblem } from '@/lib/actions/shop';
import { getUser } from '@/lib/auth';
import { BUSINESS_DOORS } from '@/lib/business-doors';
import { shopDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

const COPY: Record<
  ShopKind,
  {
    /** "a service shop": the thing applied for, or added. */
    shop: string;
    headline: string;
    pitch: string;
    /** Adding one to a business that exists: the headline, and what it does for that business. */
    add: string;
    adds: (business: string) => string;
  }
> = {
  service: {
    shop: 'a service shop',
    headline: 'List your shop.',
    pitch:
      'Create a service account and submit your shop for CARZA verification. Your listing goes live only after approval.',
    add: 'Add your service shop.',
    adds: (business) =>
      `List ${business} in Services, under the login and team you already have. Your listing goes live only after CARZA approves it.`,
  },
  parts: {
    shop: 'a parts shop',
    headline: 'List your parts.',
    pitch:
      'Create a parts account and submit your business for CARZA verification. Your shop page and your prices go live only after approval.',
    add: 'Add your parts shop.',
    adds: (business) =>
      `Put ${business}’s own prices on the parts drivers are looking for, under the login and team you already have. Your shop page and prices go live only after CARZA approves them.`,
  },
};

/** Why a saved application couldn't be sent as it was (see the finish actions). Fixed copy only. */
const problems = (application: string): Record<FinishProblem, string> => ({
  invalid: 'Some details in your application need another look. Check the form and send it again.',
  zip: 'We don’t recognise that ZIP code. Check it and send your application again.',
  conflict: `You already have ${application} application in review. Open it to see where it stands.`,
  limit: 'Too many applications today. Try again tomorrow.',
  failed: 'We couldn’t send your application. Check the form and try again.',
});

const linkClass = 'text-foreground font-semibold underline underline-offset-4';

/**
 * Adding this kind of shop to a business the person owns and Carza has approved for something else
 * (canAddShop, checked by the caller and again by the database). The shorter form: Carza knows the
 * business. The shop still waits for Carza: nothing here makes it public or opens its tools.
 */
async function AddToBusiness({ kind, business }: { kind: ShopKind; business: BusinessMembership }) {
  const { area, name } = BUSINESS_DOORS[kind];
  const copy = COPY[kind];
  const details = await getDealershipSettings(await createClient(), business.dealershipId);
  if (!details) redirect(`${area}/join` as Route);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>{`Carza / ${name} access`}</AccessKicker>
        <h1 className="font-display text-4xl leading-[1.05] font-extrabold tracking-tight">
          {copy.add}
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          {copy.adds(business.name)}
        </p>
      </div>
      {kind === 'parts' && !siteLabel(details.website) ? (
        // Every price links to the business's own website, so a parts shop can't be without one.
        <AccessNote>
          <strong className="block">Add your website first</strong>
          Every price you set links to a page on your own website, and CARZA has no website for{' '}
          {business.name}. Add it in{' '}
          <Link href={`/dealer/${business.dealershipId}/settings` as Route} className={linkClass}>
            your business settings
          </Link>
          , then come back here.
        </AccessNote>
      ) : (
        <ShopApplicationForm
          kind={kind}
          mode="add"
          dealershipId={business.dealershipId}
          addedTo={business.name}
          initial={{
            postalCode: details.postal_code.slice(0, 5),
            // A service listing needs a number to call: the business's, unless they give another.
            ...(kind === 'service' ? { phone: details.phone ?? '' } : {}),
          }}
        />
      )}
      <p className="text-muted-foreground text-center text-sm">
        A different business?{' '}
        <Link
          href={`${area}/join` as Route}
          className="text-foreground font-semibold hover:underline"
        >
          Apply as a new one
        </Link>
      </p>
    </div>
  );
}

/**
 * Create Service Account, or Create Parts Account. Signed out, the form also creates the login. Signed
 * in, it applies with the account the person already has, and the owner of a business Carza has
 * approved for something else can add the shop to that business instead (?b=). Either way the shop
 * waits for Carza: nothing here makes it public or opens its tools.
 */
export async function ShopJoin({
  kind,
  searchParams,
}: {
  kind: ShopKind;
  searchParams: Promise<{ problem?: string | string[]; b?: string | string[] }>;
}) {
  const { area, name } = BUSINESS_DOORS[kind];
  const copy = COPY[kind];
  const { problem, b } = await searchParams;
  const user = await getUser();
  const businesses = user ? await getMyBusinesses(await createClient(), user.id) : [];
  // One open application at a time: show that one instead of a second form.
  if (hasOpenApplicationFor(businesses, kind)) redirect(`${area}/application` as Route);
  // Their businesses this kind of shop can be added to, and the one they picked. An id that isn't one
  // of those is ignored.
  const addable = businesses.filter((m) => canAddShop(m, kind));
  const chosen = addable.find((m) => m.dealershipId === b);
  if (chosen) return <AddToBusiness kind={kind} business={chosen} />;
  // A business of theirs still waiting for its first approval: the shop can be added to it afterwards.
  const waiting = businesses.find(
    (m) =>
      m.role === 'owner' &&
      m.kinds[kind] === null &&
      Object.values(m.kinds).some((status) => status === 'pending' || status === 'needs_info'),
  );
  const PROBLEMS = problems(copy.shop);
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
      {addable.length ? (
        <AccessPanel
          title="Add it to a business you already run"
          hint="Same login, same team. CARZA already knows the business, so the form is shorter; it approves the new shop separately."
        >
          <ul className="divide-y text-sm">
            {addable.map((m) => (
              <li key={m.dealershipId}>
                <Link
                  href={`${area}/join?b=${m.dealershipId}` as Route}
                  className="flex min-h-12 items-center justify-between gap-3 py-2 font-semibold hover:underline"
                >
                  <span className="min-w-0 truncate">{m.name}</span>
                  <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </AccessPanel>
      ) : waiting ? (
        <AccessNote>
          Is this for <strong>{waiting.name}</strong>? Once CARZA approves it you can add{' '}
          {copy.shop} to it from here, under the same login and team. The form below applies as a
          separate business.
        </AccessNote>
      ) : null}
      {addable.length ? (
        <p className="text-muted-foreground text-sm">Or apply as a separate business:</p>
      ) : null}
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
