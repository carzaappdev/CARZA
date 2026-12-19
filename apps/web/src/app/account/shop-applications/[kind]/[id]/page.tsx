import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import {
  getDealershipActivity,
  getOwnShopPrices,
  getPartsApplication,
  getServiceApplication,
  type PartsApplicationView,
  type ServiceApplicationView,
  type TypedClient,
} from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  PART_CATEGORY_LABELS,
  SHOP_KINDS,
  dealerReviewActions,
  formatPartPrice,
  openingHoursRows,
  parseOpeningHours,
  serviceTitle,
  siteLabel,
  stateName,
  type ShopKind,
} from '@carza/shared';
import {
  ReviewAccount,
  ReviewFacts,
  ReviewHistory,
  ReviewWebsite,
} from '@/components/dealer/review-page';
import { RemovePartPhotoButton } from '@/components/dealer/remove-part-photo-button';
import { RemovePriceButton } from '@/components/dealer/remove-price-button';
import { SellerPhotoThumb, sellerPhotoUrl } from '@/components/parts/seller-photo';
import { ReviewPanel } from '@/components/dealer/review-panel';
import { getUser, requireAdmin } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Shop application' };

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

type Facts = [string, string | null | undefined][];

const WORDS: Record<ShopKind, { label: string; section: string; view: string; seen: string }> = {
  service: {
    label: 'Service shop',
    section: 'Listing',
    view: 'View in Services',
    seen: 'What members see once the shop is approved.',
  },
  parts: {
    label: 'Parts shop',
    section: 'Shop page',
    view: 'View shop page',
    seen: 'What members see once the shop is approved, next to the prices it sets.',
  },
};

/** A service shop's listing, as its reviewer reads it. */
function serviceListing({ shop }: ServiceApplicationView) {
  const hours = parseOpeningHours(shop.opening_hours);
  const facts: Facts = [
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
  return { facts, path: `/parts/services/shop/${shop.slug}` };
}

/** A parts business's shop page, as its reviewer reads it. */
function partsPage({ shop }: PartsApplicationView) {
  const facts: Facts = [
    ['Name', shop.name],
    ['Sells', shop.categories.map((c) => PART_CATEGORY_LABELS[c]).join(', ')],
    ['Description', shop.description],
    ['Based in', `${shop.city}, ${shop.region} ${shop.postal_code}`],
    ['Phone', shop.phone ?? 'Not shown'],
    ['Shop page', shop.paused ? 'Paused by the shop' : null],
  ];
  return { facts, path: `/parts/shop/${shop.slug}` };
}

/**
 * The business, its shop of this kind and its application, with the shop as its reviewer reads it.
 * `reviewed`: whether Carza has reviewed the business's website as it stands, for this shop. A service
 * listing shows a website the business had reviewed anywhere. A parts shop's prices are matched to
 * the website, so only its own review counts (this page, which shows the prices).
 */
async function load(supabase: TypedClient, kind: ShopKind, id: string) {
  if (kind === 'service') {
    const found = await getServiceApplication(supabase, id);
    return (
      found && {
        found,
        ...serviceListing(found),
        prices: null,
        reviewed: found.website_reviewed_at !== null,
      }
    );
  }
  const found = await getPartsApplication(supabase, id);
  return (
    found && {
      found,
      ...partsPage(found),
      // Every price the shop has set, public right now or not: RLS shows them to Carza.
      prices: await getOwnShopPrices(supabase, id),
      reviewed: found.shop.website !== null,
    }
  );
}

/**
 * One shop, for Carza's reviewer: its listing or shop page as members would see it, what the business
 * told Carza about itself (never public), who to contact, the full history including Carza's own
 * notes, and the decision. Admins only.
 */
export default async function ShopApplicationReviewPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  if (!FULL_EXPERIENCE) notFound();
  const { kind: named, id } = await params;
  await requireAdmin(`/account/shop-applications/${named}/${id}`);
  const kind = SHOP_KINDS.find((known) => known === named);
  if (!kind || !z.guid().safeParse(id).success) notFound();

  const supabase = await createClient();
  // The fingerprint is taken BEFORE the details are read, never alongside them. If the applicant
  // changes something in between, this screen shows the newer details with the older fingerprint and
  // the decision is refused: the safe way round. (Read after, it could vouch for details never shown.)
  const { data: seenVersion } = await supabase.rpc('shop_review_version', {
    p_dealership_id: id,
    p_kind: kind,
  });
  const [loaded, history, owners, me] = await Promise.all([
    load(supabase, kind, id),
    getDealershipActivity(supabase, id, { limit: 100 }),
    supabase.rpc('admin_dealership_owner', { p_dealership_id: id }),
    getUser(),
  ]);
  if (!loaded) notFound();
  const { found, facts: listing, path, prices, reviewed } = loaded;
  const { shop, application: app } = found;
  const words = WORDS[kind];
  const mine = owners.data?.some((o) => o.user_id === me?.id) ?? false;
  const host = siteLabel(found.website);

  // What else Carza knows this business as: a shop added to it is reviewed by itself, but its
  // reviewer should know the business is not new.
  const also = [
    found.verification_status
      ? `Dealership (${DEALERSHIP_STATUS_LABELS[found.verification_status]})`
      : null,
    found.other
      ? `${WORDS[kind === 'service' ? 'parts' : 'service'].label} (${DEALERSHIP_STATUS_LABELS[found.other.status]})`
      : null,
  ].filter(Boolean);

  const business: Facts = [
    ['Legal name', app?.legal_name],
    ['Also on CARZA as', also.join(', ') || null],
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
          <p className="text-muted-foreground text-sm">{words.label}</p>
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
            shop={kind}
            seenVersion={seenVersion ?? ''}
            actions={dealerReviewActions(shop.status, { address: found.website, reviewed })}
          />
        )}
      </section>

      <section aria-labelledby="listing" className="flex flex-col gap-2 rounded-2xl border p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id="listing" className="font-display text-lg font-bold">
            {words.section}
          </h2>
          {shop.status === 'verified' && !shop.paused ? (
            <Link
              href={path as Route}
              className="text-sm font-semibold underline-offset-4 hover:underline"
            >
              {words.view}
            </Link>
          ) : null}
        </div>
        <p className="text-muted-foreground text-sm">{words.seen}</p>
        <ReviewFacts facts={listing} />
        {found.website ? (
          <dl className="border-t text-sm">
            <ReviewWebsite
              website={found.website}
              reviewedAt={reviewed ? found.website_reviewed_at : null}
            />
          </dl>
        ) : null}
        {prices ? (
          <p className="text-muted-foreground border-t pt-3 text-sm">
            {host
              ? `Every price this shop sets has to link to a page on ${host}. Approve the website only if that is the shop’s own store, not a site it shares with other sellers.`
              : 'This business has no website CARZA can match links to, so none of its prices can show.'}
          </p>
        ) : null}
      </section>

      {prices ? (
        <section aria-labelledby="prices" className="flex flex-col gap-2 rounded-2xl border p-4">
          <h2 id="prices" className="font-display text-lg font-bold">
            Prices
          </h2>
          {prices.length ? (
            <ul className="divide-y text-sm">
              {prices.map((p) => (
                <li key={p.part.id} className="flex flex-col gap-0.5 py-2.5">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 font-medium break-words">
                      {p.part.brand} {p.part.name}
                    </span>
                    <span className="shrink-0 font-semibold">{formatPartPrice(p.priceCents)}</span>
                  </span>
                  {/* Shown as text, not a link: the reviewer decides whether to visit it. */}
                  <span className="text-muted-foreground text-xs break-all">{p.url}</span>
                  {mine ? null : (
                    <RemovePriceButton
                      dealershipId={found.id}
                      partId={p.part.id}
                      part={`${p.part.brand} ${p.part.name}`}
                    />
                  )}
                  {p.photos.length ? (
                    <ul
                      aria-label={`Photos of ${p.part.brand} ${p.part.name}`}
                      className="mt-1.5 flex flex-wrap gap-3"
                    >
                      {p.photos.map((photo, i) => (
                        <li key={photo.id} className="flex flex-col items-start gap-1.5">
                          {/* The whole photo, to judge it by: the square here crops it. */}
                          <a
                            href={sellerPhotoUrl(photo.path)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Open photo ${i + 1} of ${p.part.brand} ${p.part.name}`}
                            className="focus-visible:ring-ring/50 rounded-xl outline-none focus-visible:ring-[3px]"
                          >
                            <SellerPhotoThumb path={photo.path} className="size-24" sizes="96px" />
                          </a>
                          {mine ? null : (
                            <RemovePartPhotoButton
                              photoId={photo.id}
                              label={`photo ${i + 1} of ${p.part.brand} ${p.part.name}`}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              No prices yet. A shop can only set them once it is approved.
            </p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="business" className="flex flex-col gap-2 rounded-2xl border p-4">
        <h2 id="business" className="font-display text-lg font-bold">
          Business
        </h2>
        <p className="text-muted-foreground text-sm">For CARZA’s review. Never shown to members.</p>
        <ReviewFacts facts={business} />
      </section>

      <ReviewAccount owners={owners.data} business="business" />

      <ReviewHistory history={history} />
    </>
  );
}
