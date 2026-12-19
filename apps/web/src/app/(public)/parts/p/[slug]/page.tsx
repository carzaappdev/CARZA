import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { BadgeCheckIcon, ExternalLinkIcon, XIcon } from 'lucide-react';
import {
  getCarModNames,
  getPartBySlug,
  getPartFitments,
  getPartReviewSummary,
  getPartReviews,
  getPartSellers,
} from '@carza/db';
import {
  PART_CATEGORY_LABELS,
  fitmentLabel,
  formatPartPrice,
  formatRating,
  garageModSchema,
  partFitLine,
  partSearchUrl,
  reviewCountLabel,
} from '@carza/shared';
import { CategoryIcon } from '@/components/garage/category-icon';
import { ShareButton } from '@/components/listings/share-button';
import { BuyLink, SellerNote } from '@/components/parts/buy-link';
import { HavePart } from '@/components/parts/have-part';
import { PartGallery } from '@/components/parts/part-gallery';
import { PartReviews } from '@/components/parts/part-reviews';
import { PartTabs } from '@/components/parts/part-tabs';
import { SellerPhotoThumb, sellerPhotoUrl } from '@/components/parts/seller-photo';
import { PartPhoto, partPhotoUrl } from '@/components/parts/sold-by-carza';
import { Stars } from '@/components/parts/stars';
import { Button } from '@/components/ui/button';
import { partsVehicle } from '@/lib/parts';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/utils';
import { getViewer } from '@/lib/viewer';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ car?: string | string[] }>;
};

const load = cache(async (slug: string) =>
  /^[a-z0-9-]{1,80}$/.test(slug) ? getPartBySlug(await createClient(), slug) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const part = await load((await params).slug);
  if (!part) return { title: 'Parts' };
  const title = `${part.brand} ${part.name}`;
  return {
    title,
    description: part.blurb,
    // A shared link shows the product where Carza has a picture of it.
    openGraph: part.photo ? { title, images: [partPhotoUrl(part.photo)] } : undefined,
  };
}

/**
 * One part of the catalog (full experience only; see lib/stage), laid out the way a store shows a
 * product (Mahdy's reference, 2026-12-16): the picture's place, the brand over the name, the price,
 * whether it is listed for the vehicle Parts is looking at, one main button, and tabs for the rest.
 *
 * Carza takes no orders yet. A cart is decided (Mahdy, 2026-12-16) and not built, and nothing here
 * pretends to be one: the price is the lowest an approved parts business asks, and the main button
 * is still the way to that part on the seller's own website. Photos come from the sellers (the same
 * day): the picture's place shows the photos of the seller whose price leads, the one named under
 * the price, and the part's category until that seller has added some. Every seller's first photo
 * is next to its name on the Sellers tab.
 *
 * A part Carza sells itself (the same day: the air freshener, "sold by Carza") shows Carza's own
 * picture and price. It can't be ordered before the cart exists, so its main button is switched off
 * and says "Coming soon" (Mahdy's choice), and the screen says so in words too.
 *
 * Members' reviews are at the bottom (the same day: stars and comments), and their average sits
 * under the name once there is one. Carza shows no rating a member didn't give.
 */
export default async function PartPage({ params, searchParams }: Props) {
  const [{ slug }, { car: pick }] = await Promise.all([params, searchParams]);
  const [part, { user, supabase, car, to }, viewer] = await Promise.all([
    load(slug),
    partsVehicle(pick),
    getViewer(),
  ]);
  if (!part) notFound();
  const [sellers, fitments, build, reviews, rating] = await Promise.all([
    getPartSellers(supabase, part.id),
    getPartFitments(supabase, part.id),
    car ? getCarModNames(supabase, car.id) : null,
    getPartReviews(supabase, part.id),
    getPartReviewSummary(supabase, part.id),
  ]);

  const fullName = `${part.brand} ${part.name}`;
  /** What Carza asks, where Carza is the one selling this part. */
  const carzaPrice = part.carzaPriceCents;
  const cheapest = sellers[0];
  const { fit, line: fitLine } = partFitLine(fitments, car);
  // "I have this" is for a part listed for the car, as in My Garage, whose build would take its name.
  // Not for what Carza sells itself: nobody has one before it goes on sale.
  const canHave =
    carzaPrice === null && car && fit && garageModSchema.shape.name.safeParse(fullName).success;

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 px-4 py-4">
      <div className="flex items-center justify-between">
        <Button asChild variant="outline" size="icon" className="rounded-full">
          <Link href={to('/parts/all')}>
            <XIcon aria-hidden />
            <span className="sr-only">All parts</span>
          </Link>
        </Button>
        {/* The part's own address: not the vehicle this visit happens to be looking at. */}
        <ShareButton
          title={fullName}
          path={`/parts/p/${part.slug}`}
          iconOnly
          className="rounded-full"
        />
      </div>

      {/* The picture's place: one box, the same size on every part, with a picture or without
          (Mahdy, 2026-12-16: "The photo container doesn't need to become smaller, keep the display
          for parts the same as the reference UI"). A picture fills it. */}
      <div className="bg-muted/50 relative flex aspect-[4/3] flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl">
        {cheapest?.photos.length ? (
          <PartGallery
            photos={cheapest.photos.map((photo) => sellerPhotoUrl(photo.path))}
            title={fullName}
          />
        ) : part.photo ? (
          <PartPhoto
            file={part.photo}
            alt={fullName}
            sizes="(min-width: 640px) 608px, 100vw"
            priority
          />
        ) : (
          <>
            <CategoryIcon
              category={part.category}
              className="bg-background size-24 rounded-3xl"
              iconClassName="size-11"
            />
            <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
              {PART_CATEGORY_LABELS[part.category]}
            </p>
          </>
        )}
      </div>

      <header className="flex flex-col gap-1">
        <p className="text-sm font-semibold break-words">{part.brand}</p>
        <h1 className="font-display text-2xl leading-tight font-bold tracking-tight break-words">
          {part.name}
        </h1>
        {rating.average !== null ? (
          <a
            href="#reviews"
            aria-label={`Rated ${formatRating(rating.average)} out of 5, ${reviewCountLabel(rating.count)}. Go to the reviews`}
            className="focus-visible:ring-ring/50 mt-1 flex w-fit items-center gap-1.5 rounded text-sm outline-none focus-visible:ring-[3px]"
          >
            <Stars value={rating.average} className="text-sm" />
            <span className="font-semibold">{formatRating(rating.average)}</span>
            <span className="text-muted-foreground">({rating.count})</span>
          </a>
        ) : null}
      </header>

      {carzaPrice !== null ? (
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-3xl leading-none font-bold tracking-tight">
            {formatPartPrice(carzaPrice)}
          </p>
          <p className="text-sm font-semibold">Sold by Carza</p>
        </div>
      ) : cheapest ? (
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-3xl leading-none font-bold tracking-tight">
            {sellers.length > 1 ? (
              <span className="text-muted-foreground mr-1.5 text-base font-semibold tracking-normal">
                From
              </span>
            ) : null}
            {formatPartPrice(cheapest.priceCents)}
          </p>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
            <Link
              href={`/parts/shop/${cheapest.shop.slug}` as Route}
              className="text-foreground focus-visible:ring-ring/50 rounded font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
            >
              {cheapest.shop.name}
            </Link>
            <span className="inline-flex items-center gap-1">
              <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified seller
            </span>
            {sellers.length > 1 ? <span>· {sellers.length} sellers</span> : null}
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          No seller on Carza has put a price on this part yet.
        </p>
      )}

      {fitLine ? (
        <p
          className={cn(
            'w-fit rounded-full px-3 py-1.5 text-xs font-semibold',
            fit === 'model' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
          )}
        >
          {fitLine}
        </p>
      ) : null}

      <div className="flex flex-col items-center gap-1">
        {carzaPrice !== null ? (
          <>
            <Button disabled className="h-14 w-full rounded-full text-base">
              Coming soon
            </Button>
            <p className="text-muted-foreground pt-1 text-center text-xs leading-relaxed">
              Carza isn’t taking orders for this yet.
            </p>
          </>
        ) : cheapest ? (
          <BuyLink url={cheapest.url} className="h-14 w-full text-base" />
        ) : (
          <Button asChild variant="outline" className="h-14 w-full rounded-full text-base">
            <a href={partSearchUrl(car, fullName)} target="_blank" rel="noopener noreferrer">
              Find prices online <ExternalLinkIcon aria-hidden />
              <span className="sr-only">(opens a web search)</span>
            </a>
          </Button>
        )}
        {canHave ? (
          <HavePart
            carId={car.id}
            category={part.category}
            name={fullName}
            onBuild={build?.has(fullName.toLowerCase()) ?? false}
          />
        ) : null}
      </div>

      <PartTabs
        tabs={[
          {
            id: 'details',
            label: 'Details',
            content: <p className="text-[15px] leading-relaxed">{part.blurb}</p>,
          },
          {
            id: 'fits',
            label: 'Fits',
            content: (
              <>
                {fitments.length ? (
                  <ul className="bg-card divide-y rounded-2xl border">
                    {fitments.map((fitment, i) => (
                      <li key={i} className="px-4 py-3 text-sm font-medium break-words">
                        {fitmentLabel(fitment)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    Carza hasn’t listed this part for any car yet.
                  </p>
                )}
                <p className="text-muted-foreground text-xs leading-relaxed">
                  This list is Carza’s own, by make, model and year. It is not a verified fitment
                  check: confirm the part number for your exact trim before you buy.
                </p>
              </>
            ),
          },
          // A part nobody sells has no Sellers tab: the line under its name has said so.
          ...(sellers.length
            ? [
                {
                  id: 'sellers',
                  label: `Sellers (${sellers.length})`,
                  content: (
                    <section aria-label="Where to buy">
                      <ul className="flex flex-col gap-3">
                        {sellers.map((s) => (
                          <li
                            key={s.shop.id}
                            className="bg-card flex flex-col gap-3 rounded-2xl border p-4"
                          >
                            <div className="flex items-start justify-between gap-3">
                              {s.photos[0] ? <SellerPhotoThumb path={s.photos[0].path} /> : null}
                              <div className="min-w-0 flex-1">
                                <Link
                                  href={`/parts/shop/${s.shop.slug}` as Route}
                                  className="focus-visible:ring-ring/50 rounded font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-[3px]"
                                >
                                  {s.shop.name}
                                </Link>
                                <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
                                  <span className="inline-flex items-center gap-1 font-semibold">
                                    <BadgeCheckIcon className="size-3.5" aria-hidden /> Verified
                                    seller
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
                    </section>
                  ),
                },
              ]
            : []),
        ]}
      />

      {/* What a price here is, once, whichever tab is open. */}
      {cheapest ? <SellerNote /> : null}

      <PartReviews
        partId={part.id}
        path={`/parts/p/${part.slug}`}
        reviews={reviews}
        summary={rating}
        viewerId={user?.id ?? null}
        closed={carzaPrice !== null}
        carzaAccount={viewer !== null && (viewer.isAdmin || viewer.badge === 'official')}
      />
    </div>
  );
}
