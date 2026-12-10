import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BanIcon, CircleAlertIcon, ShieldCheckIcon, type LucideIcon } from 'lucide-react';
import { getMyBusinesses, getServiceApplication, type ServiceApplicationView } from '@carza/db';
import { SERVICE_CATEGORIES, US_STATES, formatDay, type VerificationStatus } from '@carza/shared';
import { AccessKicker, AccessNote, AccessPanel } from '@/components/dealer/access';
import {
  ApplicationFacts,
  ApplicationStatus,
  SignOutLink,
} from '@/components/dealer/application-status';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Service application' };

const stateName = (code: string) => US_STATES.find(([c]) => c === code)?.[1] ?? code;
const serviceTitle = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug)?.title;

// Which application to show when someone has more than one: the one that needs them first.
const ORDER: VerificationStatus[] = ['needs_info', 'pending', 'suspended', 'rejected', 'verified'];

const HEADINGS: Record<
  VerificationStatus,
  { Icon: LucideIcon; kicker: string; title: string; body: string }
> = {
  pending: {
    Icon: ShieldCheckIcon,
    kicker: 'Application / Pending review',
    title: 'Application pending',
    body: 'CARZA checks your business details and your listing before your shop appears in Services or Service Tools are switched on.',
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
    body: 'CARZA reviewed this application and couldn’t approve it. Your shop isn’t listed.',
  },
  suspended: {
    Icon: BanIcon,
    kicker: 'Shop / Suspended',
    title: 'Shop suspended',
    body: 'CARZA has paused this shop. Its listing is hidden and Service Tools are closed until CARZA lifts the suspension.',
  },
  verified: {
    Icon: ShieldCheckIcon,
    kicker: 'Application / Approved',
    title: 'Your shop is approved',
    body: 'Service Tools are open for you and the team you invite.',
  },
};

function steps(a: ServiceApplicationView): [string, string][] {
  const { status, paused } = a.shop;
  const received = formatDay(
    a.application ? a.application.submitted_at : a.shop.created_at,
    a.shop.timezone,
  );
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
  const listing =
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
    ['Listing in Services', listing],
  ];
}

/**
 * Where a service shop's application stands, for its owner: the real state, CARZA's message when there
 * is one, and what was sent. This page is as far as an applicant gets until a CARZA admin approves the
 * shop: nothing is listed and no Service Tools open before that.
 */
export default async function ServiceApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  const user = await requireUser('/service-shop/application', '/service-shop/login');
  const supabase = await createClient();
  const shops = (await getMyBusinesses(supabase, user.id)).flatMap((b) =>
    b.kinds.service ? [{ ...b, status: b.kinds.service }] : [],
  );
  if (!shops.length) redirect('/service-shop/join');

  const owned = shops
    .filter((m) => m.role === 'owner')
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const { d } = await searchParams;
  const chosen = owned.find((m) => m.dealershipId === d) ?? owned[0];
  const found = chosen ? await getServiceApplication(supabase, chosen.dealershipId) : null;

  // Staff of a shop that isn't approved right now: there is nothing of theirs to show.
  if (!found) {
    if (shops.some((m) => m.status === 'verified')) redirect('/service-shop');
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <AccessKicker>Carza / Service tools</AccessKicker>
          <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
            Service Tools aren’t available
          </h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed">
            Your shop’s access isn’t active right now. Ask the shop’s owner for details.
          </p>
        </div>
        <SignOutLink />
      </div>
    );
  }

  const { shop, application: app } = found;
  const status = shop.status;
  const open = status === 'pending' || status === 'needs_info';
  const facts: [string, string | null | undefined][] = app
    ? [
        ['Legal name', app.legal_name],
        ['Shop name', shop.name],
        [
          'Registration',
          [stateName(app.registration_state), app.registration_number].filter(Boolean).join(' · '),
        ],
        ['Services', shop.categories.map(serviceTitle).filter(Boolean).join(', ')],
        ['About your shop', shop.description],
        [
          'Business address',
          [
            found.address_line1,
            found.address_line2,
            `${found.city}, ${found.region} ${found.postal_code}`,
          ]
            .filter(Boolean)
            .join(', '),
        ],
        [
          'Your listing shows',
          shop.address_line1 ? 'Your street address' : `${shop.city}, ${shop.region} only`,
        ],
        ['Phone', shop.phone ?? found.phone],
        ['Business email', found.email],
        ['Website', found.website],
        ['Representative', `${app.representative_name}, ${app.representative_title}`],
      ]
    : [];
  const others = owned.filter((m) => m.dealershipId !== found.id);

  return (
    <div className="flex flex-col gap-5">
      <ApplicationStatus {...HEADINGS[status]} steps={steps(found)} />

      {app?.review_message && status !== 'verified' ? (
        <AccessNote>
          <strong className="block">Message from CARZA</strong>
          <span className="whitespace-pre-line">{app.review_message}</span>
        </AccessNote>
      ) : null}

      {status === 'verified' ? (
        <Link
          href={`/dealer/${found.id}` as Route}
          className="bg-foreground text-background focus-visible:ring-ring/50 flex h-13 min-h-12 items-center justify-center rounded-xl text-sm font-bold outline-none focus-visible:ring-[3px]"
        >
          Open Service Tools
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
              href={`/service-shop/application/edit?d=${found.id}` as Route}
              className="focus-visible:ring-ring/50 flex h-12 items-center justify-center rounded-full border text-sm font-bold outline-none focus-visible:ring-[3px]"
            >
              {status === 'needs_info' ? 'Update and send back' : 'Edit application'}
            </Link>
          ) : null}
        </AccessPanel>
      ) : null}

      {status === 'rejected' ? (
        <AccessNote>
          If you think this is a mistake, reply to CARZA’s email about this application. You can
          also{' '}
          <Link href="/service-shop/join" className="font-semibold underline underline-offset-4">
            start a new application
          </Link>
          .
        </AccessNote>
      ) : null}

      {others.length ? (
        <AccessPanel title="Your other shops">
          <ul className="divide-y text-sm">
            {others.map((m) => (
              <li key={m.dealershipId}>
                <Link
                  href={`/service-shop/application?d=${m.dealershipId}` as Route}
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
