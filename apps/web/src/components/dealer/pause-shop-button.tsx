'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import type { ShopKind } from '@carza/shared';
import { pausePartsShop, pauseServiceListing } from '@/lib/actions/shop';
import { dealerButton } from './ui';

const KINDS = {
  service: {
    pause: pauseServiceListing,
    confirm:
      'Pause your listing? Members won’t find your shop in Services until you put it back. The conversations you already have stay open.',
    paused: 'Listing paused.',
    back: 'Your listing is back in Services.',
    off: 'Pause Listing',
    on: 'Put Listing Back',
  },
  parts: {
    pause: pausePartsShop,
    confirm:
      'Pause your shop page? Members won’t see it or your prices until you put it back. Nothing is deleted.',
    paused: 'Shop page paused.',
    back: 'Your shop page and prices are showing again.',
    off: 'Pause Shop Page',
    on: 'Put Shop Page Back',
  },
} as const satisfies Record<ShopKind, unknown>;

/**
 * Takes a service shop's listing, or a parts shop's page and prices, off Carza for now, or puts them
 * back. For the owner and admins; the server and the database check again.
 */
export function PauseShopButton({
  kind,
  dealershipId,
  paused,
}: {
  kind: ShopKind;
  dealershipId: string;
  paused: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const words = KINDS[kind];
  return (
    <button
      type="button"
      disabled={pending}
      className={dealerButton(paused ? 'dark' : 'outline')}
      onClick={() => {
        if (!paused && !window.confirm(words.confirm)) return;
        startTransition(async () => {
          const result = await words.pause({ dealershipId, paused: !paused });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success(result.data.paused ? words.paused : words.back);
          router.refresh();
        });
      }}
    >
      {pending ? 'Saving…' : paused ? words.on : words.off}
    </button>
  );
}
