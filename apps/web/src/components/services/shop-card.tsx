import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { BadgeCheckIcon, WrenchIcon } from 'lucide-react';
import type { ServiceShopCard } from '@carza/db';
import {
  SERVICE_CATEGORIES,
  formatDistance,
  openStatus,
  parseOpeningHours,
  type ServiceCategorySlug,
} from '@carza/shared';
import { dealershipImageUrl } from '@/lib/dealership-image';
import { cn } from '@/lib/utils';

/** The services a shop is listed under, as members read them: "Detailing · Tint & Wraps". */
export const serviceTitles = (categories: readonly ServiceCategorySlug[]) =>
  SERVICE_CATEGORIES.filter((s) => categories.includes(s.slug))
    .map((s) => s.title)
    .join(' · ');

/**
 * One shop in Services results. Every shop listed here has been approved by CARZA (nothing else is
 * ever returned), which is what "Verified" on it means.
 */
export function ShopCard({ shop }: { shop: ServiceShopCard }) {
  const hours = parseOpeningHours(shop.opening_hours);
  const status = hours ? openStatus(hours, shop.timezone) : null;
  return (
    <Link
      href={`/parts/services/shop/${shop.slug}` as Route}
      className="bg-card hover:border-foreground/30 focus-visible:ring-ring/50 flex items-start gap-3 rounded-3xl border p-4 outline-none focus-visible:ring-[3px]"
    >
      <span className="bg-muted relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl border">
        {shop.logo_path ? (
          <Image
            src={dealershipImageUrl(shop.logo_path)}
            alt=""
            fill
            sizes="56px"
            className="object-cover"
          />
        ) : (
          <WrenchIcon className="text-muted-foreground size-6" aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="leading-tight font-semibold break-words">{shop.name}</span>
          <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold">
            <BadgeCheckIcon className="size-3" aria-hidden /> Verified
          </span>
        </span>
        <span className="text-muted-foreground text-sm">{serviceTitles(shop.categories)}</span>
        <span className="text-muted-foreground text-sm">
          {shop.city}, {shop.region}
          {shop.distance_m !== null ? ` · ${formatDistance(shop.distance_m)} away` : ''}
        </span>
        {status ? (
          <span
            className={cn(
              'text-sm',
              status.open
                ? 'font-medium text-emerald-700 dark:text-emerald-400'
                : 'text-muted-foreground',
            )}
          >
            {status.text}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
