import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import type { CarzaPart } from '@carza/db';
import { formatPartPrice } from '@carza/shared';

// What a part Carza sells itself shows wherever it appears (Mahdy, 2026-12-16: "featured in the parts
// section, sold by Carza"): Carza's own picture of it, Carza's price, and that it can't be ordered
// yet. Carza takes no orders until its cart exists.

/** Where the site serves Carza's own picture of a part it sells (`parts.photo`). */
export const partPhotoUrl = (file: string) => `/catalog/${file}`;

/**
 * Carza's own picture of a part it sells, filling the box it is put in and cut to that box's shape:
 * three wide by two high on a card, as the pictures are, and four by three on the part's own
 * screen, where the picture's place is the same size on every part. So a picture keeps what
 * matters clear of its left and right edges. `alt` is for the screen where the picture stands for
 * the product; on a card the name is next to it.
 */
export function PartPhoto({
  file,
  sizes,
  alt = '',
  priority = false,
}: {
  file: string;
  sizes: string;
  alt?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={partPhotoUrl(file)}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      className="object-cover"
    />
  );
}

/** Carza's price on a card, and that the part can't be ordered yet. */
export function CarzaPrice({ cents }: { cents: number }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm leading-tight font-bold">
        {formatPartPrice(cents)}
        <span className="text-muted-foreground text-[11px] font-semibold"> · Sold by Carza</span>
      </p>
      <p className="bg-muted text-muted-foreground w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold">
        Coming soon
      </p>
    </div>
  );
}

/**
 * The front of Parts features what Carza sells itself, above the parts for the member's own vehicle
 * (Mahdy's choice, 2026-12-16). Each card opens the product's own screen.
 */
export function CarzaFeatured({
  parts,
  to,
}: {
  parts: CarzaPart[];
  /** Where a card leads (see PartGrid). */
  to: (path: string) => Route;
}) {
  if (!parts.length) return null;
  return (
    <section aria-labelledby="carza-featured" className="flex flex-col gap-3">
      <h2 id="carza-featured" className="font-display text-xl font-bold tracking-tight">
        Featured
      </h2>
      <ul className="flex flex-col gap-3">
        {parts.map((part) => (
          <li key={part.id}>
            <Link
              href={to(`/parts/p/${part.slug}`)}
              className="bg-card hover:bg-accent/40 focus-visible:ring-ring/50 flex items-center gap-3.5 rounded-2xl border p-3 outline-none focus-visible:ring-[3px]"
            >
              {part.photo ? (
                <div className="bg-muted relative aspect-[3/2] w-[45%] shrink-0 overflow-hidden rounded-xl">
                  <PartPhoto file={part.photo} sizes="(min-width: 640px) 263px, 45vw" />
                </div>
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-muted-foreground text-[11px] font-bold tracking-wide break-words uppercase">
                  {part.brand}
                </p>
                <h3 className="text-[15px] leading-snug font-semibold break-words">{part.name}</h3>
                <CarzaPrice cents={part.priceCents} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
