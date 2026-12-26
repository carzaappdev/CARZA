import { ExternalLinkIcon } from 'lucide-react';
import { isPartLink, siteHost } from '@carza/shared';
import { cn } from '@/lib/utils';

/**
 * The way out to a seller's own website, where the member buys. Carza takes no payment and holds no
 * stock: this is a link, and it says where it goes. Only ever a full https address on a plain host
 * (the database holds nothing else, and checks it is on the seller's reviewed website); anything else
 * renders nothing.
 */
export function BuyLink({ url, className }: { url: string; className?: string }) {
  if (!isPartLink(url)) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(
        'bg-foreground text-background focus-visible:ring-ring/50 inline-flex min-h-10 max-w-full items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold outline-none focus-visible:ring-[3px]',
        className,
      )}
    >
      <span className="truncate">Buy on {siteHost(url)}</span>
      <ExternalLinkIcon className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">(opens the seller’s website)</span>
    </a>
  );
}

/** What a price on Carza is, wherever one is shown. */
export function SellerNote() {
  return (
    <p className="text-muted-foreground text-xs leading-relaxed">
      CARZA has checked these businesses. Their parts are theirs to sell: CARZA doesn’t sell or ship
      them, take payment for them or set their prices. A price is the seller’s own and can change,
      and you buy on the seller’s website. Confirm the part number for your exact trim before you
      buy.
    </p>
  );
}
