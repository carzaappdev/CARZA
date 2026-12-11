import type { Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BanIcon, CircleAlertIcon, ShieldCheckIcon, type LucideIcon } from 'lucide-react';
import { z } from 'zod';
import { getMyBusinesses } from '@carza/db';
import type { ShopKind, VerificationStatus } from '@carza/shared';
import { AccessKicker, AccessNote, AccessPanel } from '@/components/dealer/access';
import {
  ApplicationFacts,
  ApplicationStatus,
  SignOutLink,
} from '@/components/dealer/application-status';
import { ShopApplicationForm } from '@/components/dealer/shop-application-form';
import { requireUser } from '@/lib/auth';
import { BUSINESS_DOORS } from '@/lib/business-doors';
import { getShopStanding, type ShopStanding } from '@/lib/shop-standing';
import { createClient } from '@/lib/supabase/server';

// A shop application's own pages, for a service shop or a parts business: where it stands, and
// correcting it while Carza hasn't decided. The two doors differ only in their words.

// Which application to show when someone has more than one: the one that needs them first.
const ORDER: VerificationStatus[] = ['needs_info', 'pending', 'suspended', 'rejected', 'verified'];

type Heading = { Icon: LucideIcon; kicker: string; title: string; body: string };

const WORDS: Record<
  ShopKind,
  {
    /** The last step of an application: what goes public, and where. */
    live: string;
    /** What each state means for this kind of shop. */
    pending: string;
    rejected: string;
    suspended: string;
    verified: string;
  }
> = {
  service: {
    live: 'Listing in Services',
    pending:
      'CARZA checks your business details and your listing before your shop appears in Services or Service Tools are switched on.',
    rejected: 'CARZA reviewed this application and couldn’t approve it. Your shop isn’t listed.',
    suspended:
      'CARZA has paused this shop. Its listing is hidden and Service Tools are closed until CARZA lifts the suspension.',
    verified: 'Service Tools are open for you and the team you invite.',
  },
  parts: {
    live: 'Shop page and prices',
    pending:
      'CARZA checks your business details, your shop page and your website before anything is public or Parts Tools are switched on.',
    rejected:
      'CARZA reviewed this application and couldn’t approve it. Your shop page isn’t public.',
    suspended:
      'CARZA has paused this shop. Its page and its prices are hidden and Parts Tools are closed until CARZA lifts the suspension.',
    verified: 'Parts Tools are open for you and the team you invite.',
  },
};

const headings = (kind: ShopKind): Record<VerificationStatus, Heading> => ({
  pending: {
    Icon: ShieldCheckIcon,
    kicker: 'Application / Pending review',
    title: 'Application pending',
    body: WORDS[kind].pending,
  },
  needs_info: {
    Icon: CircleAlertIcon,
    kicker: 'Application / More information needed',
    title: 'CARZA needs more information',
    body: 'Your application is on hold until you answer. Update it below and send it back.',
  },
  rejected: {
    Icon: BanIcon,
    kicker: 'Application / Declined',
    title: 'Application declined',
    body: WORDS[kind].rejected,
  },
  suspended: {
    Icon: BanIcon,
    kicker: 'Shop / Suspended',
    title: 'Shop suspended',
    body: WORDS[kind].suspended,
  },
  verified: {
    Icon: ShieldCheckIcon,
    kicker: 'Application / Approved',
    title: 'Your shop is approved',
    body: WORDS[kind].verified,
  },
});

function steps(kind: ShopKind, { status, paused, received }: ShopStanding): [string, string][] {
  const review =
    status === 'needs_info'
      ? 'Waiting for your reply'
      : status === 'pending'
        ? 'In progress'
        : 'Complete';
  const decision =
    status === 'verified' || status === 'suspended'
      ? 'Approved'
      : status === 'rejected'
        ? 'Declined'
        : 'CARZA admin only';
  const live =
    status === 'verified'
      ? paused
        ? 'Paused by you'
        : 'Live'
      : status === 'suspended'
        ? 'Suspended'
        : 'Only after approval';
  return [
    ['Application received', received],
    ['CARZA review', review],
    ['Approval decision', decision],
    [WORDS[kind].live, live],
  ];
}

type Search = Promise<{ d?: string | string[] }>;

/**
 * Where a shop's application stands, for its owner: the real state, CARZA's message when there is
 * one, and what was sent. This page is as far as an applicant gets until a CARZA admin approves the
 * shop: nothing is public and no tools open before that.
 */
export async function ShopApplicationStatus({
  kind,
  searchParams,
}: {
  kind: ShopKind;
  searchParams: Search;
}) {
  const { area, name, tools } = BUSINESS_DOORS[kind];
  const user = await requireUser(`${area}/application`, `${area}/login`);
  const supabase = await createClient();
  const shops = (await getMyBusinesses(supabase, user.id)).flatMap((b) => {
    const status = b.kinds[kind];
    return status ? [{ ...b, status }] : [];
  });
  if (!shops.length) redirect(`${area}/join` as Route);

  const owned = shops
    .filter((m) => m.role === 'owner')
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const { d } = await searchParams;
  const chosen = owned.find((m) => m.dealershipId === d) ?? owned[0];
  const found = chosen ? await getShopStanding(supabase, kind, chosen.dealershipId) : null;

  // Staff of a shop that isn't approved right now: there is nothing of theirs to show.
  if (!found) {
    if (shops.some((m) => m.status === 'verified')) redirect(area as Route);
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <AccessKicker>{`Carza / ${name} tools`}</AccessKicker>
          <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
            {tools} aren’t available
          </h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed">
            Your shop’s access isn’t active right now. Ask the shop’s owner for details.
          </p>
        </div>
        <SignOutLink />
      </div>
    );
  }

  const { status, facts } = found;
  const HEADINGS = headings(kind);
  const open = status === 'pending' || status === 'needs_info';
  const others = owned.filter((m) => m.dealershipId !== found.id);

  return (
    <div className="flex flex-col gap-5">
      <ApplicationStatus {...HEADINGS[status]} steps={steps(kind, found)} />

      {found.reviewMessage && status !== 'verified' ? (
        <AccessNote>
          <strong className="block">Message from CARZA</strong>
          <span className="whitespace-pre-line">{found.reviewMessage}</span>
        </AccessNote>
      ) : null}

      {status === 'verified' ? (
        <Link
          href={`/dealer/${found.id}` as Route}
          className="bg-foreground text-background focus-visible:ring-ring/50 flex h-13 min-h-12 items-center justify-center rounded-xl text-sm font-bold outline-none focus-visible:ring-[3px]"
        >
          Open {tools}
        </Link>
      ) : null}

      {facts.length ? (
        <AccessPanel
          title="Your application"
          hint="Your legal name, registration, business address and email are for CARZA’s review only."
        >
          <ApplicationFacts facts={facts} />
          {open ? (
            <Link
              href={`${area}/application/edit?d=${found.id}` as Route}
              className="focus-visible:ring-ring/50 flex h-12 items-center justify-center rounded-full border text-sm font-bold outline-none focus-visible:ring-[3px]"
            >
              {status === 'needs_info' ? 'Update and send back' : 'Edit application'}
            </Link>
          ) : null}
        </AccessPanel>
      ) : null}

      {status === 'rejected' ? (
        <AccessNote>
          If you think this is a mistake, reply to CARZA’s email about this application.{' '}
          {found.addedTo ? (
            // A new application would be a separate business, not this one's shop.
            <>CARZA can open it again for {found.addedTo}.</>
          ) : (
            <>
              You can also{' '}
              <Link
                href={`${area}/join` as Route}
                className="font-semibold underline underline-offset-4"
              >
                start a new application
              </Link>
              .
            </>
          )}
        </AccessNote>
      ) : null}

      {others.length ? (
        <AccessPanel title="Your other shops">
          <ul className="divide-y text-sm">
            {others.map((m) => (
              <li key={m.dealershipId}>
                <Link
                  href={`${area}/application?d=${m.dealershipId}` as Route}
                  className="flex justify-between gap-3 py-2.5 hover:underline"
                >
                  <span className="min-w-0 truncate font-medium">{m.name}</span>
                  <span className="text-muted-foreground shrink-0">{HEADINGS[m.status].title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </AccessPanel>
      ) : null}

      <SignOutLink />
    </div>
  );
}

/**
 * Corrects a shop application that is still open (waiting for Carza, or sent back for more
 * information). RLS returns the application only to the business's owner; the database refuses the
 * update for anyone else, and once Carza has decided.
 */
export async function ShopApplicationEdit({
  kind,
  searchParams,
}: {
  kind: ShopKind;
  searchParams: Search;
}) {
  const { area, name } = BUSINESS_DOORS[kind];
  await requireUser(`${area}/application`, `${area}/login`);
  const { d } = await searchParams;
  const found = z.guid().safeParse(d).success
    ? await getShopStanding(await createClient(), kind, d as string)
    : null;
  const open = found?.status === 'pending' || found?.status === 'needs_info';
  // No facts: not the owner, so not theirs to correct.
  if (!found || !found.facts.length || !open) redirect(`${area}/application` as Route);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>{`Carza / ${name} application`}</AccessKicker>
        <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
          Update your application
        </h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed">
          Correct anything that has changed, then send it back to CARZA for review.
        </p>
      </div>
      {found.reviewMessage ? (
        <AccessNote>
          <strong className="block">Message from CARZA</strong>
          <span className="whitespace-pre-line">{found.reviewMessage}</span>
        </AccessNote>
      ) : null}
      <ShopApplicationForm
        kind={kind}
        mode="edit"
        dealershipId={found.id}
        // A shop that was added to a business gets the shorter form: nothing about the business.
        addedTo={found.addedTo ?? undefined}
        initial={found.form}
      />
    </div>
  );
}
