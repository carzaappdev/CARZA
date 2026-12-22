'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { removePartOfferAsCarza } from '@/lib/actions/shop';

/**
 * Carza's reviewer takes one of a shop's prices down (see removePartOfferAsCarza). The server checks
 * the admin again; the shop's record says who removed it.
 */
export function RemovePriceButton({
  dealershipId,
  partId,
  part,
}: {
  dealershipId: string;
  partId: number;
  /** "COBB Accessport": named in the question and to screen readers. */
  part: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Remove the price for ${part}`}
      className="focus-visible:ring-ring/50 hover:bg-accent self-start rounded-lg border px-2.5 py-1 text-xs font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
      onClick={() => {
        if (
          !window.confirm(
            `Take this shop’s price for ${part} off CARZA? The shop is told nothing by itself: its record shows CARZA removed it.`,
          )
        )
          return;
        startTransition(async () => {
          const result = await removePartOfferAsCarza({ dealershipId, partId });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success('Price removed.');
          router.refresh();
        });
      }}
    >
      {pending ? 'Removing…' : 'Remove'}
    </button>
  );
}
