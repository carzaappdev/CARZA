import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeftIcon, MapPinIcon } from 'lucide-react';
import { getPartsShopBySlug, getShopPrices } from '@carza/db';
import { PART_CATEGORIES, PART_CATEGORY_LABELS, formatPartPrice } from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { BuyLink, SellerNote } from '@/components/parts/buy-link';
import { SellerPhotoThumb } from '@/components/parts/seller-photo';
import { ShopContacts, ShopTop } from '@/components/parts/shop-page';
import { getBusinessMembership, getUser } from '@/lib/auth';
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

      <ShopTop
        shop={shop}
        listed={listed}
        mine={mine}
        viewerId={user?.id ?? null}
        targetType="parts_shop"
        verified="Verified seller"
        whenPaused="Your shop page is paused: members can’t see it or your prices until you put it back."
        notPublic="A shop page appears once CARZA has approved it."
      >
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
      </ShopTop>

      <ShopContacts phone={shop.phone} website={shop.website}>
        <li className="flex items-center gap-2">
          <MapPinIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span>
            Based in {shop.city}, {shop.region}
          </span>
        </li>
      </ShopContacts>
      <p className="text-muted-foreground text-xs">
        Carza doesn’t guarantee a business’s cars, parts, prices or work. What you buy or have done
        is between you and the business.
      </p>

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
                      {p.photos[0] ? <SellerPhotoThumb path={p.photos[0].path} /> : null}
                      <div className="min-w-0 flex-1">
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
