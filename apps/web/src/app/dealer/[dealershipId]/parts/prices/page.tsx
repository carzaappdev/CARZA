import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  getAllParts,
  getCarzaParts,
  getDealershipSettings,
  getOwnShopPrices,
  getPartsShop,
} from '@carza/db';
import {
  PART_CATEGORY_LABELS,
  isSameSite,
  meetsDealerRole,
  partPriceField,
  siteLabel,
} from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { PartPhotosManager } from '@/components/dealer/part-photos-manager';
import { PartPriceForm } from '@/components/dealer/part-prices';
import { DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { requirePartsMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Prices' };

/**
 * An approved parts business's own prices on parts from Carza's catalog, each with a link to that
 * part on the business's website. Anyone on its team sets them. Members see a price while the shop is
 * live, CARZA has checked its website, and the link is on that website: the page says which of those
 * is in the way when one is. Carza takes no payment for them. What Carza sells itself is not theirs
 * to price (the database refuses it), so it isn't offered. A part with a price can have the shop's
 * own photos (the owner, 2026-12-16), up to 4: members see them with the price.
 */
export default async function PartPricesPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role, tools } = await requirePartsMember(dealershipId);
  const supabase = await createClient();
  const [shop, business, prices, catalog, carza] = await Promise.all([
    getPartsShop(supabase, dealership.id),
    getDealershipSettings(supabase, dealership.id),
    getOwnShopPrices(supabase, dealership.id),
    getAllParts(supabase),
    getCarzaParts(supabase),
  ]);
  if (!shop || !business) notFound();
  const manages = meetsDealerRole(role, 'admin');
  const website = business.website ?? '';
  // The part of the web that is the business's own: its website's host, and the page if it is one.
  const host = siteLabel(website);
  const taken = new Set([...prices.map((p) => p.part.id), ...carza.keys()]);
  const unpriced = catalog.filter((part) => !taken.has(part.id));
  const settings = (
    <Link
      href={`/dealer/${dealership.id}/settings` as Route}
      className="font-semibold underline underline-offset-4"
    >
      Business Settings
    </Link>
  );

  return (
    <>
      <DealerHeader
        title="Prices"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />
      <p className="text-muted-foreground -mt-3 max-w-2xl text-sm">
        Put your own price on parts from CARZA’s catalog, with a link to that part on your website.
        Members buy on your site: CARZA takes no payment and holds no stock.
      </p>

      {!host ? (
        <AccessNote className="max-w-2xl">
          <strong className="block">Your business has no website yet.</strong>
          Every price links to your own website, so add it first
          {manages ? <> in {settings}.</> : ': ask your shop’s owner or an admin.'}
        </AccessNote>
      ) : !shop.website ? (
        <AccessNote className="max-w-2xl">
          <strong className="block">CARZA is checking your website ({host}).</strong>
          You can set your prices now. Members see them once the website has been checked.
        </AccessNote>
      ) : shop.paused ? (
        <AccessNote className="max-w-2xl">
          <strong className="block">Your shop page is paused.</strong>
          Members don’t see these prices until it is put back.
        </AccessNote>
      ) : null}

      {host ? (
        <>
          <section className="flex flex-col gap-3">
            <SectionTitle
              title={`Your Prices (${prices.length})`}
              action={
                shop.paused ? null : (
                  <Link
                    href={`/parts/shop/${shop.slug}` as Route}
                    className="text-muted-foreground hover:text-foreground text-xs font-bold"
                  >
                    View Shop Page
                  </Link>
                )
              }
            />
            {prices.length ? (
              <ul className="flex max-w-2xl flex-col gap-3">
                {prices.map((p) => (
                  <li
                    key={p.part.id}
                    aria-label={`${p.part.brand} ${p.part.name}`}
                    className="bg-card flex flex-col gap-3 rounded-[14px] border p-3.5"
                  >
                    <div>
                      <p className="text-muted-foreground text-[11px] font-bold tracking-wide uppercase">
                        {p.part.brand} · {PART_CATEGORY_LABELS[p.part.category]}
                      </p>
                      <p className="text-sm font-bold break-words">{p.part.name}</p>
                    </div>
                    {isSameSite(p.url, website) ? null : (
                      <p className="text-destructive text-xs font-semibold">
                        This link isn’t on your website ({host}), so members don’t see this price.
                        Change the link to the part’s page on {host}.
                      </p>
                    )}
                    <PartPriceForm
                      dealershipId={dealership.id}
                      website={website}
                      part={p.part}
                      price={partPriceField(p.priceCents)}
                      url={p.url}
                    />
                    {/* Named, so "Remove photo 1" says which part's it is when a page has several. */}
                    <div
                      role="group"
                      aria-label={`Photos of ${p.part.brand} ${p.part.name}`}
                      className="flex flex-col gap-2 border-t pt-3"
                    >
                      <p className="text-xs font-bold">Photos</p>
                      <PartPhotosManager
                        dealershipId={dealership.id}
                        partId={p.part.id}
                        part={`${p.part.brand} ${p.part.name}`}
                        photos={p.photos}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground max-w-2xl text-sm">
                You haven’t priced any parts yet. Add your first one below.
              </p>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <SectionTitle title="Add a Price" />
            {unpriced.length ? (
              <div className="bg-card max-w-2xl rounded-[14px] border p-3.5">
                <PartPriceForm dealershipId={dealership.id} website={website} parts={unpriced} />
              </div>
            ) : (
              <p className="text-muted-foreground max-w-2xl text-sm">
                You have a price on every part in the catalog.
              </p>
            )}
            <p className="text-muted-foreground max-w-2xl text-xs">
              Only parts in CARZA’s catalog can be priced here. Links have to be pages on {host}.
            </p>
          </section>
        </>
      ) : null}
    </>
  );
}
