import Image from 'next/image';
import type { ReactNode } from 'react';
import { BadgeCheckIcon, GlobeIcon, PhoneIcon } from 'lucide-react';
import { DEALERSHIP_STATUS_LABELS, isWebAddress, type VerificationStatus } from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { dealershipImageUrl } from '@/lib/dealership-image';

// The parts every shop's public page shares, a service shop's listing or a parts business's shop page.

type Shop = {
  dealership_id: string;
  slug: string;
  name: string;
  status: VerificationStatus;
  logo_path: string | null;
  cover_path: string | null;
};

/**
 * The top of a shop's page: the note for its own team while nobody else can see it, its cover, logo
 * and name, "Verified …" while it is listed, and Report for anyone not on its team. `children` go under
 * the name: what the shop does and what it says about itself.
 */
export function ShopTop({
  shop,
  listed,
  mine,
  viewerId,
  targetType,
  verified,
  whenPaused,
  notPublic,
  children,
}: {
  shop: Shop;
  listed: boolean;
  mine: boolean;
  viewerId: string | null;
  targetType: 'service_shop' | 'parts_shop';
  /** "Verified shop" */
  verified: string;
  /** What the team is told while an approved shop is paused. */
  whenPaused: string;
  /** What follows "Not public (pending)." until CARZA has approved it. */
  notPublic: string;
  children: ReactNode;
}) {
  return (
    <>
      {listed ? null : (
        <AccessNote>
          <strong className="block">Only your team can see this page.</strong>
          {shop.status === 'verified'
            ? whenPaused
            : `Not public (${DEALERSHIP_STATUS_LABELS[shop.status].toLowerCase()}). ${notPublic}`}
        </AccessNote>
      )}

      {shop.cover_path ? (
        <div className="bg-muted relative aspect-[16/6] w-full overflow-hidden rounded-2xl">
          <Image
            src={dealershipImageUrl(shop.cover_path)}
            alt={shop.name}
            fill
            priority
            sizes="(min-width: 640px) 608px, 100vw"
            className="object-cover"
          />
        </div>
      ) : null}

      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          {shop.logo_path ? (
            <span className="bg-muted relative size-14 shrink-0 overflow-hidden rounded-2xl border">
              <Image
                src={dealershipImageUrl(shop.logo_path)}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl leading-tight font-bold tracking-tight break-words">
              {shop.name}
            </h1>
            {listed ? (
              <span className="bg-muted mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold">
                <BadgeCheckIcon className="size-3.5" aria-hidden /> {verified}
              </span>
            ) : null}
          </div>
          {listed && !mine ? (
            <SafetyMenu
              targetType={targetType}
              targetId={shop.dealership_id}
              owner={{ id: shop.dealership_id, username: shop.slug }}
              viewerId={viewerId}
              reportOnly="the shop"
            />
          ) : null}
        </div>
        {children}
      </header>
    </>
  );
}

/** Where the shop is (`children`), then its phone and website when it shows them. */
export function ShopContacts({
  phone,
  website,
  children,
}: {
  phone: string | null;
  website: string | null;
  children: ReactNode;
}) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {children}
      {phone ? (
        <li className="flex items-center gap-2">
          <PhoneIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <a href={`tel:${phone}`} className="font-medium underline-offset-4 hover:underline">
            {phone}
          </a>
        </li>
      ) : null}
      {/* Only an address that reads one way. The page only ever holds one CARZA has checked. */}
      {website && isWebAddress(website) ? (
        <li className="flex items-center gap-2">
          <GlobeIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <a
            href={website}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="truncate font-medium underline-offset-4 hover:underline"
          >
            {website.replace(/^https?:\/\//, '')}
          </a>
        </li>
      ) : null}
    </ul>
  );
}
