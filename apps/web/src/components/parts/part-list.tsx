import { WrenchIcon } from 'lucide-react';
import type { CatalogPart, MatchedPart } from '@carza/db';
import { PART_CATEGORY_LABELS } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { CategoryIcon } from '@/components/garage/category-icon';

const FIT_LABEL: Record<MatchedPart['fit'], string> = {
  model: 'Listed for this model',
  make: 'Listed for this make',
  universal: 'Fits any car',
};

/** A catalog part as a shelf shows it. `fit` and `installed` are present when it is matched to a car. */
export type ShelfPart = CatalogPart & Partial<Pick<MatchedPart, 'fit' | 'installed'>>;

/**
 * Parts on a store shelf: two cards across, each with its category, brand, name and what it is. The
 * catalog has no product photos or prices, so a card shows the category's icon and neither.
 */
export function PartGrid({ parts }: { parts: ShelfPart[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3">
      {parts.map((part) => (
        <li
          key={part.id}
          className="bg-card flex min-w-0 flex-col overflow-hidden rounded-2xl border"
        >
          <div className="bg-muted/60 flex items-center gap-2 px-3 py-3">
            <CategoryIcon category={part.category} className="bg-background" />
            <span className="text-muted-foreground min-w-0 text-[11px] leading-tight font-semibold break-words">
              {PART_CATEGORY_LABELS[part.category]}
            </span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
            <span className="text-muted-foreground text-[11px] font-bold tracking-wide break-words uppercase">
              {part.brand}
            </span>
            <h3 className="text-sm leading-snug font-semibold break-words">{part.name}</h3>
            <p className="text-muted-foreground line-clamp-3 text-xs leading-snug">{part.blurb}</p>
            {part.fit ? (
              <p className="mt-auto pt-1.5 text-[11px] leading-tight font-semibold">
                {FIT_LABEL[part.fit]}
                {part.installed ? ' · On your build' : ''}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** What the matches are, and that nothing here is for sale by Carza. Goes once under the shelves. */
export function PartsNote() {
  return (
    <p className="text-muted-foreground text-xs leading-relaxed">
      Matches come from Carza’s own list by make, model and year. They are not a verified fitment
      check: confirm the part number for your exact trim before you buy. Carza doesn’t sell parts.
    </p>
  );
}

/** One category's results: the shelf, or what to say when it is empty. */
export function PartList({ parts, empty }: { parts: ShelfPart[]; empty: string }) {
  if (!parts.length) {
    return <EmptyState Icon={WrenchIcon} title="No parts here yet" body={empty} />;
  }
  return (
    <>
      <PartGrid parts={parts} />
      <PartsNote />
    </>
  );
}
