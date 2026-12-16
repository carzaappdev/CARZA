import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { WrenchIcon } from 'lucide-react';
import type { CarzaPart, CatalogPart, MatchedPart, PartPrice } from '@carza/db';
import { PART_CATEGORY_LABELS, formatPartPrice } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { CategoryIcon } from '@/components/garage/category-icon';
import { partPhoto } from '@/lib/parts';

const FIT_LABEL: Record<MatchedPart['fit'], string> = {
  model: 'Listed for this model',
  make: 'Listed for this make',
  universal: 'Fits any car',
};

/** A catalog part as a shelf shows it. `fit` and `installed` are present when it is matched to a car. */
export type ShelfPart = CatalogPart & Partial<Pick<MatchedPart, 'fit' | 'installed'>>;

/** Prices members can see, by part (getPartPrices). A part nobody sells isn't in it. */
export type PartPrices = ReadonlyMap<number, PartPrice>;

/** The parts Carza sells itself, by part (getCarzaParts). */
export type SoldByCarza = ReadonlyMap<number, CarzaPart>;

/** Where a card leads. The Parts screens pass theirs, which keeps the vehicle picked for this visit. */
type To = (path: string) => Route;
const plain: To = (path) => path as Route;

/**
 * Parts on a store shelf: two cards across, each with its category, brand, name and what it is. A
 * part has no picture unless Carza sells it itself, so a card shows the category's icon. A price
 * shows only where there is one: an approved parts business's own ("From $675 · 2 sellers"), or
 * Carza's for a part it sells itself ("$9.99 · Sold by Carza"). Every card opens the part's page.
 */
export function PartGrid({
  parts,
  prices,
  carza,
  to = plain,
}: {
  parts: ShelfPart[];
  prices?: PartPrices;
  carza?: SoldByCarza;
  to?: To;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3">
      {parts.map((part) => {
        const own = carza?.get(part.id);
        const price = own ? undefined : prices?.get(part.id);
        const card = (
          <>
            {own?.photo ? (
              <div className="bg-muted relative aspect-[3/2]">
                <Image
                  src={partPhoto(own.photo)}
                  alt=""
                  fill
                  sizes="(min-width: 640px) 298px, 50vw"
                  className="object-cover"
                />
              </div>
            ) : (
              <div className="bg-muted/60 flex items-center gap-2 px-3 py-3">
                <CategoryIcon category={part.category} className="bg-background" />
                <span className="text-muted-foreground min-w-0 text-[11px] leading-tight font-semibold break-words">
                  {PART_CATEGORY_LABELS[part.category]}
                </span>
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
              <span className="text-muted-foreground text-[11px] font-bold tracking-wide break-words uppercase">
                {part.brand}
              </span>
              <h3 className="text-sm leading-snug font-semibold break-words">{part.name}</h3>
              <p className="text-muted-foreground line-clamp-3 text-xs leading-snug">
                {part.blurb}
              </p>
              {part.fit || price || own ? (
                <div className="mt-auto flex flex-col gap-0.5 pt-1.5">
                  {part.fit ? (
                    <p className="text-[11px] leading-tight font-semibold">
                      {FIT_LABEL[part.fit]}
                      {part.installed ? ' · On your build' : ''}
                    </p>
                  ) : null}
                  {price ? (
                    <p className="text-sm leading-tight font-bold">
                      From {formatPartPrice(price.fromCents)}
                      <span className="text-muted-foreground text-[11px] font-semibold">
                        {' '}
                        · {price.sellers} {price.sellers === 1 ? 'seller' : 'sellers'}
                      </span>
                    </p>
                  ) : null}
                  {own ? (
                    <p className="text-sm leading-tight font-bold">
                      {formatPartPrice(own.priceCents)}
                      <span className="text-muted-foreground text-[11px] font-semibold">
                        {' '}
                        · Sold by Carza
                      </span>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </>
        );
        return (
          <li
            key={part.id}
            className="bg-card flex min-w-0 flex-col overflow-hidden rounded-2xl border"
          >
            <Link
              href={to(`/parts/p/${part.slug}`)}
              className="hover:bg-accent/40 focus-visible:ring-ring/50 flex min-w-0 flex-1 flex-col outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
            >
              {card}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** What the matches and the prices are, and that nothing here is sold by Carza. Goes once under the shelves. */
export function PartsNote() {
  return (
    <p className="text-muted-foreground text-xs leading-relaxed">
      Matches come from Carza’s own list by make, model and year. They are not a verified fitment
      check: confirm the part number for your exact trim before you buy. Carza sells only what is
      marked “Sold by Carza”. Every other price is the seller’s own, and you buy on the seller’s
      website.
    </p>
  );
}

/** One category's results: the shelf, or what to say when it is empty. */
export function PartList({
  parts,
  prices,
  carza,
  to,
  empty,
}: {
  parts: ShelfPart[];
  prices?: PartPrices;
  carza?: SoldByCarza;
  to?: To;
  empty: string;
}) {
  if (!parts.length) {
    return <EmptyState Icon={WrenchIcon} title="No parts here yet" body={empty} />;
  }
  return (
    <>
      <PartGrid parts={parts} prices={prices} carza={carza} to={to} />
      <PartsNote />
    </>
  );
}
