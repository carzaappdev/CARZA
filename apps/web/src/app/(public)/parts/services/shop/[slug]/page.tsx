import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeftIcon, MapPinIcon } from 'lucide-react';
import { getServiceShopBySlug, getShopPortfolio } from '@carza/db';
import { SERVICE_CATEGORIES, parseOpeningHours } from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { HoursCard } from '@/components/dealer/hours-card';
import { ShopContacts, ShopTop } from '@/components/parts/shop-page';
import { MessageShop } from '@/components/services/contact-shop';
import { Portfolio } from '@/components/services/portfolio';
import { serviceTitles } from '@/components/services/shop-card';
import { getBusinessMembership, getUser } from '@/lib/auth';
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
 * A service shop's listing (full experience only; see lib/stage): what it does, its portfolio, where,
 * when it is open, how to reach it, and a way to message it inside Carza. The database returns a listing to the
 * public only while CARZA approves of the shop and the shop has not paused it; its own team (and
 * CARZA) can open it in any state, and are told when nobody else can see it.
 */
export default async function ServiceShopPage({ params }: Props) {
  const shop = await load((await params).slug);
  if (!shop) notFound();
  const [portfolio, user] = await Promise.all([
    getShopPortfolio(await createClient(), shop.dealership_id),
    getUser(),
  ]);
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

      <ShopTop
        shop={shop}
        listed={listed}
        mine={mine}
        viewerId={user?.id ?? null}
        targetType="service_shop"
        verified="Verified shop"
        whenPaused="Your listing is paused: members can’t find it in Services until you put it back."
        notPublic="A listing appears in Services once CARZA has approved it."
      >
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
      </ShopTop>

      <Portfolio items={portfolio} shopName={shop.name} />

      <ShopContacts phone={shop.phone} website={shop.website}>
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
      </ShopContacts>

      {hours ? <HoursCard hours={hours} timeZone={shop.timezone} whose="Shop’s" /> : null}
      <p className="text-muted-foreground text-xs">
        Carza doesn’t guarantee a business’s cars, parts, prices or work. What you buy or have done
        is between you and the business.
      </p>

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
