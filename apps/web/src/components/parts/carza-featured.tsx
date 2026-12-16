import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import type { CarzaPart } from '@carza/db';
import { formatPartPrice } from '@carza/shared';
import { partPhoto } from '@/lib/parts';

/**
 * What Carza sells itself, featured at the front of Parts (Mahdy, 2026-12-16: "featured in the parts
 * section, sold by Carza"): each product's picture, name and Carza's price. Carza takes no orders
 * until its cart exists, so a product says "Coming soon" and the card opens the product's own screen.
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
    <section aria-labelledby="featured" className="flex flex-col gap-3">
      <h2 id="featured" className="font-display text-xl font-bold tracking-tight">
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
                  <Image
                    src={partPhoto(part.photo)}
                    alt=""
                    fill
                    sizes="(min-width: 640px) 263px, 45vw"
                    className="object-cover"
                  />
                </div>
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-muted-foreground text-[11px] font-bold tracking-wide break-words uppercase">
                  {part.brand}
                </p>
                <h3 className="text-[15px] leading-snug font-semibold break-words">{part.name}</h3>
                <p className="text-sm leading-tight font-bold">
                  {formatPartPrice(part.priceCents)}
                  <span className="text-muted-foreground text-[11px] font-semibold">
                    {' '}
                    · Sold by Carza
                  </span>
                </p>
                <p className="bg-muted text-muted-foreground mt-0.5 w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold">
                  Coming soon
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
