import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getDealershipActivity, getServiceApplication } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  SERVICE_CATEGORIES,
  US_STATES,
  dealerReviewActions,
  openingHoursRows,
  parseOpeningHours,
} from '@carza/shared';
import { ReviewPanel } from '@/components/dealer/review-panel';
import { getUser, requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Shop application' };

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const stateName = (code: string) => US_STATES.find(([c]) => c === code)?.[1] ?? code;
const serviceTitle = (slug: string) => SERVICE_CATEGORIES.find((s) => s.slug === slug)?.title;

type Facts = [string, string | null | undefined][];

/**
 * One service shop, for Carza's reviewer: the listing as members would see it, what the business told
 * Carza about itself (never public), who to contact, the full history including Carza's own notes, and
 * the decision. Admins only.
 */
export default async function ShopApplicationReviewPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  const { kind, id } = await params;
  await requireAdmin(`/account/shop-applications/${kind}/${id}`);
  // Service shops are the only kind of shop so far.
  if (kind !== 'service' || !z.guid().safeParse(id).success) notFound();

  const supabase = await createClient();
  // The fingerprint is taken BEFORE the details are read, never alongside them. If the applicant
  // changes something in between, this screen shows the newer details with the older fingerprint and
  // the decision is refused: the safe way round. (Read after, it could vouch for details never shown.)
  const { data: seenVersion } = await supabase.rpc('shop_review_version', {
    p_dealership_id: id,
    p_kind: kind,
  });
  const [found, history, owners, me] = await Promise.all([
    getServiceApplication(supabase, id),
    getDealershipActivity(supabase, id, { limit: 100 }),
    supabase.rpc('admin_dealership_owner', { p_dealership_id: id }),
    getUser(),
  ]);
  if (!found) notFound();
  const { shop, application: app } = found;
  const mine = owners.data?.some((o) => o.user_id === me?.id) ?? false;
  const hours = parseOpeningHours(shop.opening_hours);

  const listing: Facts = [
    ['Name', shop.name],
    ['Services', shop.categories.map(serviceTitle).filter(Boolean).join(', ')],
    ['Description', shop.description],
    ['Phone', shop.phone],
    [
      'Where',
      [shop.address_line1, shop.address_line2, `${shop.city}, ${shop.region} ${shop.postal_code}`]
        .filter(Boolean)
        .join(', '),
    ],
    ['Street address', shop.address_line1 ? null : 'Not shown: city and state only'],
    [
      'Hours',
      hours
        ? openingHoursRows(hours)
            .map((row) => `${row.label}: ${row.text}`)
            .join('\n')
        : 'None given',
    ],
    ['Listing', shop.paused ? 'Paused by the shop' : null],
  ];
  const business: Facts = [
    ['Legal name', app?.legal_name],
    [
      'Registration',
      app
        ? [stateName(app.registration_state), app.registration_number].filter(Boolean).join(' · ')
        : null,
    ],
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
    ['Business phone', found.phone],
    ['Business email', found.email],
    ['Representative', app ? `${app.representative_name}, ${app.representative_title}` : null],
    ['Submitted', app ? dateTime.format(new Date(app.submitted_at)) : null],
    ['Applicant’s note', app?.applicant_note],
    ['Last message to the shop', app?.review_message],
  ];

  return (
    <>
      <Link
        href="/account/shop-applications"
        className="text-muted-foreground hover:text-foreground -mb-2 flex items-center gap-1 self-start text-sm font-semibold"
      >
        <ChevronLeftIcon className="size-4" aria-hidden /> All shops
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight break-words sm:text-3xl">
            {shop.name}
          </h1>
          <p className="text-muted-foreground text-sm">Service shop</p>
        </div>
        <span className="bg-muted rounded-full px-3 py-1 text-sm font-semibold">
          {DEALERSHIP_STATUS_LABELS[shop.status]}
        </span>
      </div>

      <section aria-labelledby="decision" className="flex flex-col gap-3 rounded-2xl border p-4">
        <h2 id="decision" className="font-display text-lg font-bold">
          Decision
        </h2>
        {mine ? (
          <p className="text-muted-foreground text-sm">
            You belong to this business, so another CARZA admin has to review it.
          </p>
        ) : (
          <ReviewPanel
            dealershipId={found.id}
            shop="service"
            seenVersion={seenVersion ?? ''}
            actions={dealerReviewActions(shop.status, {
              address: found.website,
              reviewed: found.website_reviewed_at !== null,
            })}
          />
        )}
      </section>

      <section aria-labelledby="listing" className="flex flex-col gap-2 rounded-2xl border p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id="listing" className="font-display text-lg font-bold">
            Listing
          </h2>
          {shop.status === 'verified' && !shop.paused ? (
            <Link
              href={`/parts/services/shop/${shop.slug}` as Route}
              className="text-sm font-semibold underline-offset-4 hover:underline"
            >
              View in Services
            </Link>
          ) : null}
        </div>
        <p className="text-muted-foreground text-sm">What members see once the shop is approved.</p>
        <FactList facts={listing} />
        {found.website ? (
          <dl className="border-t text-sm">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground shrink-0">Website</dt>
              <dd className="min-w-0 text-right font-medium break-all">
                {/* Shown as text, not a link: the reviewer decides whether to visit it. */}
                {found.website}
                <span className="text-muted-foreground block text-xs font-normal">
                  {found.website_reviewed_at
                    ? 'Reviewed: shown to the public'
                    : 'Not reviewed: hidden from the public'}
                </span>
              </dd>
            </div>
          </dl>
        ) : null}
      </section>

      <section aria-labelledby="business" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="business" className="font-display text-lg font-bold">
          Business
        </h2>
        <p className="text-muted-foreground text-sm">For CARZA’s review. Never shown to members.</p>
        <FactList facts={business} />
      </section>

      <section aria-labelledby="contact" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="contact" className="font-display text-lg font-bold">
          Account
        </h2>
        {owners.data?.length ? (
          <ul className="divide-y text-sm">
            {owners.data.map((o) => (
              <li key={o.user_id} className="flex flex-col gap-0.5 py-2.5">
                <span className="font-medium">
                  {o.display_name} <span className="text-muted-foreground">@{o.username}</span>
                </span>
                <span className="break-all">{o.email}</span>
                <span className="text-muted-foreground text-xs">
                  {o.email_confirmed ? 'Email confirmed' : 'Email not confirmed yet'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">This business has no owner account.</p>
        )}
      </section>

      <section aria-labelledby="history" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="history" className="font-display text-lg font-bold">
          History
        </h2>
        {history.length ? (
          <ol className="divide-y text-sm">
            {history.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-0.5 py-2.5">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <b>
                    {entry.summary}
                    {entry.internal ? (
                      <span className="bg-muted ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold">
                        CARZA only
                      </span>
                    ) : null}
                  </b>
                  <span className="text-muted-foreground text-xs">
                    {dateTime.format(new Date(entry.createdAt))}
                  </span>
                </span>
                {entry.detail ? (
                  <span className="text-muted-foreground whitespace-pre-line">{entry.detail}</span>
                ) : null}
                <span className="text-muted-foreground text-xs">
                  {entry.actorName ?? (entry.actorKind === 'system' ? 'System' : 'Former account')}
                  {entry.actorKind === 'carza' ? ' · CARZA' : ''}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground text-sm">No history yet.</p>
        )}
      </section>
    </>
  );
}

function FactList({ facts }: { facts: Facts }) {
  return (
    <dl className="divide-y text-sm">
      {facts.map(([label, value]) =>
        value ? (
          <div key={label} className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground shrink-0">{label}</dt>
            <dd className="min-w-0 text-right font-medium break-words whitespace-pre-line">
              {value}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
