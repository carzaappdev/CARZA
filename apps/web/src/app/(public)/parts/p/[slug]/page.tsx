import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeftIcon, BadgeCheckIcon, StoreIcon } from 'lucide-react';
import { getPartBySlug, getPartSellers } from '@carza/db';
import { PART_CATEGORY_LABELS, formatPartPrice } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { CategoryIcon } from '@/components/garage/category-icon';
import { BuyLink, SellerNote } from '@/components/parts/buy-link';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) =>
  /^[a-z0-9-]{1,80}$/.test(slug) ? getPartBySlug(await createClient(), slug) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const part = await load((await params).slug);
  return part
    ? { title: `${part.brand} ${part.name}`, description: part.blurb }
    : { title: 'Parts' };
}

/**
 * One part of the catalog, and who sells it (full experience only; see lib/stage): each approved
 * parts business that has put its own price on it, cheapest first, with the way to that part on the
 * seller's own website. Carza sells nothing: there is no cart and no checkout here.
 */
export default async function PartPage({ params }: Props) {
  const part = await load((await params).slug);
  if (!part) notFound();
  const sellers = await getPartSellers(await createClient(), part.id);

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <Link
        href="/parts/all"
        className="focus-visible:ring-ring/50 text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-start rounded-full text-sm font-semibold outline-none focus-visible:ring-[3px]"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> All parts
      </Link>

      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <CategoryIcon category={part.category} />
          <span className="text-muted-foreground text-xs font-semibold">
            {PART_CATEGORY_LABELS[part.category]}
          </span>
        </div>
        <p className="text-muted-foreground text-xs font-bold tracking-wide break-words uppercase">
          {part.brand}
        </p>
        <h1 className="font-display text-2xl leading-tight font-bold tracking-tight break-words">
          {part.name}
        </h1>
        <p className="text-[15px] leading-relaxed">{part.blurb}</p>
      </header>

      <section aria-labelledby="sellers" className="flex flex-col gap-3">
        <h2 id="sellers" className="font-display text-xl font-bold tracking-tight">
          Where to buy
        </h2>
        {sellers.length ? (
          <>
            <ul className="flex flex-col gap-3">
              {sellers.map((s) => (
                <li key={s.shop.id} className="bg-card flex flex-col gap-3 rounded-2xl border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/parts/shop/${s.shop.slug}` as Route}
                        className="focus-visible:ring-ring/50 rounded font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
                      >
                        {s.shop.name}
                      </Link>
                      <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified seller
                        </span>
                        <span>
                          · {s.shop.city}, {s.shop.region}
                        </span>
                      </p>
                    </div>
                    <p className="font-display shrink-0 text-xl font-bold tracking-tight">
                      {formatPartPrice(s.priceCents)}
                    </p>
                  </div>
                  <BuyLink url={s.url} className="self-start" />
                </li>
              ))}
            </ul>
            <SellerNote />
          </>
        ) : (
          <EmptyState
            Icon={StoreIcon}
            title="No sellers yet"
            body="No approved parts business has put a price on this part yet. CARZA doesn’t sell parts itself."
          />
        )}
      </section>
    </div>
  );
}
