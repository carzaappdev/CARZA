import { WrenchIcon } from 'lucide-react';
import type { CatalogPart, MatchedPart } from '@carza/db';
import { PART_CATEGORY_LABELS } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';

const FIT_LABEL: Record<MatchedPart['fit'], string> = {
  model: 'Listed for this model',
  make: 'Listed for this make',
  universal: 'Fits any car',
};

/** Product results. `fit` and `installed` are present when the list is matched to a car. */
export function PartList({
  parts,
  empty,
}: {
  parts: (CatalogPart & Partial<Pick<MatchedPart, 'fit' | 'installed'>>)[];
  empty: string;
}) {
  if (!parts.length) {
    return <EmptyState Icon={WrenchIcon} title="No parts here yet" body={empty} />;
  }
  return (
    <>
      <ul className="flex flex-col gap-3">
        {parts.map((part) => (
          <li key={part.id} className="bg-card flex flex-col gap-1.5 rounded-3xl border p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="leading-snug font-semibold">
                {part.brand} {part.name}
              </h3>
              <span className="text-muted-foreground shrink-0 text-xs">
                {PART_CATEGORY_LABELS[part.category]}
              </span>
            </div>
            <p className="text-muted-foreground text-sm">{part.blurb}</p>
            {part.fit ? (
              <p className="text-xs font-medium">
                {FIT_LABEL[part.fit]}
                {part.installed ? ' · On your build' : ''}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs leading-relaxed">
        Matches come from Carza’s own list by make, model and year. They are not a verified fitment
        check: confirm the part number for your exact trim before you buy. Carza doesn’t sell parts.
      </p>
    </>
  );
}
