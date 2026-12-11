import type { Metadata, Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeftIcon, BadgeCheckIcon, GlobeIcon, MapPinIcon, PhoneIcon } from 'lucide-react';
import { getPartsShopBySlug, getShopPrices } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  PART_CATEGORIES,
  PART_CATEGORY_LABELS,
  formatPartPrice,
  isWebAddress,
} from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { BuyLink, SellerNote } from '@/components/parts/buy-link';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { getBusinessMembership, getUser } from '@/lib/auth';
import { dealershipImageUrl } from '@/lib/dealership-image';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) =>
  /^[a-z0-9-]{1,80}$/.test(slug) ? getPartsShopBySlug(await createClient(), slug) : null,
);

const sells = (categories: readonly string[]) =>
  PART_CATEGORIES.filter((c) => categories.includes(c)).map((c) => PART_CATEGORY_LABELS[c]);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await load((await params).slug);
  return shop
    ? {
        title: shop.name,
        description: `${sells(shop.categories).join(', ')}. Based in ${shop.city}, ${shop.region}.`,
      }
    : { title: 'Parts' };
}

/**
 * A parts business's shop page (full experience only; see lib/stage): what it sells, where it is
 * based, its own website, and its own prices on parts from Carza's catalog, each with the way to that
 * part on its site. The database returns the page and the prices to the public only while CARZA
 * approves of the shop and the shop has not paused it; its own team (and CARZA) can open the page in
 * any state, and are told when nobody else can see it.
 */
export default async function PartsShopPage({ params }: Props) {
  const shop = await load((await params).slug);
  if (!shop) notFound();
  const user = await getUser();
  // The shop's own team doesn't report itself. (The database refuses it as well.)
  const mine = user ? (await getBusinessMembership(shop.dealership_id)) !== null : false;
  const listed = shop.status === 'verified' && !shop.paused;
  // What members see, whoever is looking: nothing for a shop that isn't listed.
  const prices = await getShopPrices(await createClient(), shop.dealership_id);

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href="/parts"
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Parts
      </Link>

      {listed ? null : (
        <AccessNote>
          <strong className="block">Only your team can see this page.</strong>
          {shop.status === 'verified'
            ? 'Your shop page is paused: members can’t see it or your prices until you put it back.'
            : `Not public (${DEALERSHIP_STATUS_LABELS[shop.status].toLowerCase()}). A shop page appears once CARZA has approved it.`}
        </AccessNote>
      )}

      {shop.cover_path ? (
        <div className="bg-muted relative aspect-[16/6] w-full overflow-hidden rounded-2xl">
          <Image
            src={dealershipImageUrl(shop.cover_path)}
            alt={shop.name}
            fill
            priority
            sizes="(min-width: 640px) 608px, 100vw"
            className="object-cover"
          />
        </div>
      ) : null}

      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          {shop.logo_path ? (
            <span className="bg-muted relative size-14 shrink-0 overflow-hidden rounded-2xl border">
              <Image
                src={dealershipImageUrl(shop.logo_path)}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl leading-tight font-bold tracking-tight break-words">
              {shop.name}
            </h1>
            {listed ? (
              <span className="bg-muted mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold">
                <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified seller
              </span>
            ) : null}
          </div>
          {listed && !mine ? (
            <SafetyMenu
              targetType="parts_shop"
              targetId={shop.dealership_id}
              owner={{ id: shop.dealership_id, username: shop.slug }}
              viewerId={user?.id ?? null}
              reportOnly="the shop"
            />
          ) : null}
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label="Sells">
          {sells(shop.categories).map((label) => (
            <li
              key={label}
              className="inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium"
            >
              {label}
            </li>
          ))}
        </ul>
        {shop.description ? (
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{shop.description}</p>
        ) : null}
      </header>

      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex items-center gap-2">
          <MapPinIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span>
            Based in {shop.city}, {shop.region}
          </span>
        </li>
        {shop.phone ? (
          <li className="flex items-center gap-2">
            <PhoneIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <a
              href={`tel:${shop.phone}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {shop.phone}
            </a>
          </li>
        ) : null}
        {/* Only an address that reads one way. The page only ever holds one CARZA has checked. */}
        {shop.website && isWebAddress(shop.website) ? (
          <li className="flex items-center gap-2">
            <GlobeIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <a
              href={shop.website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="truncate font-medium underline-offset-4 hover:underline"
            >
              {shop.website.replace(/^https?:\/\//, '')}
            </a>
          </li>
        ) : null}
      </ul>

      {mine && shop.status === 'verified' ? (
        <AccessNote>
          This is your shop’s page.{' '}
          <Link
            href={`/dealer/${shop.dealership_id}/parts` as Route}
            className="font-semibold underline underline-offset-4"
          >
            Open your Parts Tools
          </Link>{' '}
          to change it or your prices.
        </AccessNote>
      ) : null}

      {listed ? (
        <section aria-labelledby="prices" className="flex flex-col gap-3">
          <h2 id="prices" className="font-display text-xl font-bold tracking-tight">
            Prices from this seller
          </h2>
          {prices.length ? (
            <>
              <ul className="flex flex-col gap-3">
                {prices.map((p) => (
                  <li
                    key={p.part.id}
                    className="bg-card flex flex-col gap-3 rounded-2xl border p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-muted-foreground text-[11px] font-bold tracking-wide break-words uppercase">
                          {p.part.brand} · {PART_CATEGORY_LABELS[p.part.category]}
                        </p>
                        <Link
                          href={`/parts/p/${p.part.slug}` as Route}
                          className="focus-visible:ring-ring/50 rounded font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
                        >
                          {p.part.name}
                        </Link>
                      </div>
                      <p className="font-display shrink-0 text-xl font-bold tracking-tight">
                        {formatPartPrice(p.priceCents)}
                      </p>
                    </div>
                    <BuyLink url={p.url} className="self-start" />
                  </li>
                ))}
              </ul>
              <SellerNote />
            </>
          ) : (
            <p className="text-muted-foreground text-sm">
              This seller hasn’t put a price on any part in CARZA’s catalog yet. Its own website has
              what it sells.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
