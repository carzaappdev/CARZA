import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BanIcon, CircleAlertIcon, ShieldCheckIcon, type LucideIcon } from 'lucide-react';
import { getDealerApplication, getMyDealerships, type DealerApplicationView } from '@carza/db';
import { LOT_SIZE_LABELS, US_STATES, type VerificationStatus } from '@carza/shared';
import { AccessKicker, AccessNote, AccessPanel } from '@/components/dealer/access';
import {
  ApplicationFacts,
  ApplicationStatus,
  SignOutLink,
} from '@/components/dealer/application-status';
import { DocumentList, DocumentUpload } from '@/components/dealer/documents';
import { formatDay } from '@/components/dealer/ui';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer application' };

const stateName = (code: string) => US_STATES.find(([c]) => c === code)?.[1] ?? code;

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
    body: 'CARZA verifies your dealership license, business details and authorized representative before activating Dealer Tools.',
  },
  needs_info: {
    Icon: CircleAlertIcon,
    kicker: 'Application / More information needed',
    title: 'CARZA needs more information',
    body: 'Your application is on hold until you answer. Update it below, add any documents that were asked for, and send it back.',
  },
  rejected: {
    Icon: BanIcon,
    kicker: 'Application / Declined',
    title: 'Application declined',
    body: 'CARZA reviewed this application and couldn’t approve it. Dealer Tools stay locked.',
  },
  suspended: {
    Icon: BanIcon,
    kicker: 'Dealership / Suspended',
    title: 'Dealer access suspended',
    body: 'CARZA has paused this dealership. Dealer Tools are closed and its cars are hidden until CARZA lifts the suspension.',
  },
  verified: {
    Icon: ShieldCheckIcon,
    kicker: 'Application / Approved',
    title: 'Your dealership is approved',
    body: 'Dealer Tools are open for you and the staff you invite.',
  },
};

function steps(a: DealerApplicationView): [string, string][] {
  const status = a.verification_status;
  const received = formatDay(a.application ? a.application.submitted_at : a.created_at, a.timezone);
  const verification =
    status === 'needs_info'
      ? 'Waiting for your reply'
      : status === 'pending'
        ? a.documents.length
          ? 'In progress'
          : 'Waiting for your documents'
        : 'Complete';
  const decision =
    status === 'verified' || status === 'suspended'
      ? 'Approved'
      : status === 'rejected'
        ? 'Declined'
        : 'CARZA admin only';
  const access =
    status === 'verified' ? 'Active' : status === 'suspended' ? 'Suspended' : 'Only after approval';
  return [
    ['Application received', received],
    ['CARZA verification', verification],
    ['Approval decision', decision],
    ['Dealer login activated', access],
  ];
}

/**
 * Where a dealership application stands, for its owner: the approved "Application pending" screen, with
 * the real state, CARZA's message when there is one, and the private documents. This page is as far as
 * an applicant gets until a CARZA admin approves the dealership.
 */
export default async function DealerApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  const user = await requireUser('/dealer/application', '/dealer/login');
  const supabase = await createClient();
  const memberships = await getMyDealerships(supabase, user.id);
  if (!memberships.length) redirect('/dealer/join');

  const owned = memberships
    .filter((m) => m.role === 'owner')
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const { d } = await searchParams;
  const chosen = owned.find((m) => m.dealershipId === d) ?? owned[0];
  const application = chosen ? await getDealerApplication(supabase, chosen.dealershipId) : null;

  // Staff of a dealership that isn't approved right now: there is nothing of theirs to show.
  if (!application) {
    if (memberships.some((m) => m.status === 'verified')) redirect('/dealer');
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <AccessKicker>Carza / Dealer tools</AccessKicker>
          <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
            Dealer Tools aren’t available
          </h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed">
            Your dealership’s access isn’t active right now. Ask the dealership’s owner for details.
          </p>
        </div>
        <SignOutLink />
      </div>
    );
  }

  const status = application.verification_status;
  const heading = HEADINGS[status];
  const open = status === 'pending' || status === 'needs_info';
  const app = application.application;
  const facts: [string, string | null | undefined][] = app
    ? [
        ['Legal name', app.legal_name],
        ['Public name', application.name],
        ['Dealer license', `${stateName(app.license_state)} · ${app.license_number}`],
        [
          'Address',
          [
            application.address_line1,
            application.address_line2,
            `${application.city}, ${application.region} ${application.postal_code}`,
          ]
            .filter(Boolean)
            .join(', '),
        ],
        ['Business phone', application.phone],
        ['Business email', application.email],
        ['Lot size', LOT_SIZE_LABELS[app.lot_size]],
        ['Website', application.website],
        ['Representative', `${app.representative_name}, ${app.representative_title}`],
      ]
    : [];
  const others = owned.filter((m) => m.dealershipId !== application.id);

  return (
    <div className="flex flex-col gap-5">
      <ApplicationStatus {...heading} steps={steps(application)} />

      {app?.review_message && status !== 'verified' ? (
        <AccessNote>
          <strong className="block">Message from CARZA</strong>
          <span className="whitespace-pre-line">{app.review_message}</span>
        </AccessNote>
      ) : null}

      {status === 'verified' ? (
        <Link
          href={`/dealer/${application.id}` as Route}
          className="bg-foreground text-background focus-visible:ring-ring/50 flex h-13 min-h-12 items-center justify-center rounded-xl text-sm font-bold outline-none focus-visible:ring-[3px]"
        >
          Open Dealer Dashboard
        </Link>
      ) : null}

      {status === 'rejected' ? null : (
        <AccessPanel
          title="Verification documents"
          hint={
            open
              ? 'Dealer license, business registration and proof that you’re authorized. Private: only you and CARZA’s reviewers can open them.'
              : 'Private: only you and CARZA’s reviewers can open them.'
          }
        >
          {application.documents.length ? (
            <DocumentList
              documents={application.documents}
              canRemove={open}
              timeZone={application.timezone}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              {open
                ? 'Nothing uploaded yet. CARZA can’t approve an application without at least one document.'
                : 'No documents on file.'}
            </p>
          )}
          <DocumentUpload dealershipId={application.id} count={application.documents.length} />
        </AccessPanel>
      )}

      {facts.length ? (
        <AccessPanel title="Your application">
          <ApplicationFacts facts={facts} />
          {open ? (
            <Link
              href={`/dealer/application/edit?d=${application.id}` as Route}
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
          <Link href="/dealer/join" className="font-semibold underline underline-offset-4">
            start a new application
          </Link>
          .
        </AccessNote>
      ) : null}

      {others.length ? (
        <AccessPanel title="Your other dealerships">
          <ul className="divide-y text-sm">
            {others.map((m) => (
              <li key={m.dealershipId}>
                <Link
                  href={`/dealer/application?d=${m.dealershipId}` as Route}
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
