import type { Metadata, Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeftIcon, BadgeCheckIcon, GlobeIcon, MapPinIcon, PhoneIcon } from 'lucide-react';
import { getServiceShopBySlug } from '@carza/db';
import {
  DEALERSHIP_STATUS_LABELS,
  SERVICE_CATEGORIES,
  isWebAddress,
  parseOpeningHours,
} from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { HoursCard } from '@/components/dealer/hours-card';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { MessageShop } from '@/components/services/contact-shop';
import { serviceTitles } from '@/components/services/shop-card';
import { getBusinessMembership, getUser } from '@/lib/auth';
import { dealershipImageUrl } from '@/lib/dealership-image';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) =>
  /^[a-z0-9-]{1,80}$/.test(slug) ? getServiceShopBySlug(await createClient(), slug) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await load((await params).slug);
  return shop
    ? {
        title: shop.name,
        description: `${serviceTitles(shop.categories)} in ${shop.city}, ${shop.region}.`,
      }
    : { title: 'Services' };
}

/**
 * A service shop's listing (full experience only; see lib/stage): what it does, where, when it is
 * open, how to reach it, and a way to message it inside Carza. The database returns a listing to the
 * public only while CARZA approves of the shop and the shop has not paused it; its own team (and
 * CARZA) can open it in any state, and are told when nobody else can see it.
 */
export default async function ServiceShopPage({ params }: Props) {
  const shop = await load((await params).slug);
  if (!shop) notFound();
  const user = await getUser();
  // The shop's own team doesn't message or report itself. (The database refuses both as well.)
  const mine = user ? (await getBusinessMembership(shop.dealership_id)) !== null : false;
  const listed = shop.status === 'verified' && !shop.paused;
  const hours = parseOpeningHours(shop.opening_hours);
  const services = SERVICE_CATEGORIES.filter((s) => shop.categories.includes(s.slug));

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href="/parts/services"
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> Services
      </Link>

      {listed ? null : (
        <AccessNote>
          <strong className="block">Only your team can see this page.</strong>
          {shop.status === 'verified'
            ? 'Your listing is paused: members can’t find it in Services until you put it back.'
            : `Not public (${DEALERSHIP_STATUS_LABELS[shop.status].toLowerCase()}). A listing appears in Services once CARZA has approved it.`}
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
                <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified shop
              </span>
            ) : null}
          </div>
          {listed && !mine ? (
            <SafetyMenu
              targetType="service_shop"
              targetId={shop.dealership_id}
              owner={{ id: shop.dealership_id, username: shop.slug }}
              viewerId={user?.id ?? null}
              reportOnly="the shop"
            />
          ) : null}
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label="Services">
          {services.map((s) => (
            <li key={s.slug}>
              <Link
                href={`/parts/services/${s.slug}` as Route}
                className="hover:bg-accent focus-visible:ring-ring/50 inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
              >
                {s.title}
              </Link>
            </li>
          ))}
        </ul>
        {shop.description ? (
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{shop.description}</p>
        ) : null}
      </header>

      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex items-start gap-2">
          <MapPinIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {shop.address_line1
              ? [
                  shop.address_line1,
                  shop.address_line2,
                  `${shop.city}, ${shop.region} ${shop.postal_code}`,
                ]
                  .filter(Boolean)
                  .join(', ')
              : `${shop.city}, ${shop.region}`}
            {shop.address_line1 ? null : (
              <span className="text-muted-foreground block">
                No storefront address listed. Ask the shop where it works.
              </span>
            )}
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
        {/* Only an address that reads one way. The listing only ever holds one CARZA has checked. */}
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

      {hours ? <HoursCard hours={hours} timeZone={shop.timezone} whose="Shop’s" /> : null}

      {mine ? (
        <AccessNote>
          This is your shop’s listing.{' '}
          <Link
            href={`/dealer/${shop.dealership_id}/service` as Route}
            className="font-semibold underline underline-offset-4"
          >
            Open your listing’s tools
          </Link>{' '}
          to change it.
        </AccessNote>
      ) : listed ? (
        <div className="flex flex-col gap-2">
          <MessageShop
            dealershipId={shop.dealership_id}
            shopName={shop.name}
            slug={shop.slug}
            signedIn={user !== null}
          />
          <p className="text-muted-foreground text-xs">
            CARZA has checked this business. CARZA doesn’t do the work, set the price or guarantee
            it: agree the job and the price with the shop.
          </p>
        </div>
      ) : null}
    </div>
  );
}
