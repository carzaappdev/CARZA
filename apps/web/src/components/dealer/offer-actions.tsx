'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { acceptOffer, counterOffer, declineOffer } from '@/lib/actions/dealer-offers';
import { dealerButton } from './ui';

type Mode = 'accept' | 'counter' | 'decline';

const field =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3 py-2.5 text-base outline-none focus-visible:ring-4';

const COPY: Record<Mode, { submit: string; done: string; note: string }> = {
  accept: {
    submit: 'Accept Offer',
    done: 'Offer accepted. The buyer has been told.',
    note: 'How to complete the purchase, or who to ask for.',
  },
  counter: {
    submit: 'Send Counteroffer',
    done: 'Counteroffer sent. The buyer has been told.',
    note: 'A word on the price.',
  },
  decline: {
    submit: 'Decline Offer',
    done: 'Offer declined. The buyer has been told.',
    note: 'A word on why, or what you could accept.',
  },
};

/**
 * What the dealership can do with one offer: accept it, counter with another price, or decline it.
 * Each asks once before it is sent, because the buyer is told straight away. Accepting agrees a
 * price; the sale is recorded separately, from the car.
 */
export function OfferActions({
  offerId,
  can,
  amount,
  accepted,
}: {
  offerId: string;
  can: { accept: boolean; counter: boolean; decline: boolean };
  /** The buyer's offer, formatted: "$140,000". */
  amount: string;
  /** True when this offer is the agreed one: declining it undoes the deal. */
  accepted: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [counter, setCounter] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open(next: Mode) {
    setMode(mode === next ? null : next);
    setError(null);
    setNote('');
    setCounter('');
  }

  function submit() {
    if (!mode) return;
    setError(null);
    const send: Record<Mode, () => Promise<ActionResult<null>>> = {
      accept: () => acceptOffer({ offerId, note }),
      counter: () => counterOffer({ offerId, amount: counter, note }),
      decline: () => declineOffer({ offerId, note }),
    };
    startTransition(async () => {
      const result = await send[mode]();
      if (!result.ok) {
        setError(result.error.message);
        if (result.error.code === 'VALIDATION') return;
        // Someone else may have answered it first: close the form and show what is true now.
        setMode(null);
        return router.refresh();
      }
      toast.success(COPY[mode].done);
      setMode(null);
      router.refresh();
    });
  }

  if (!can.accept && !can.counter && !can.decline)
    return error ? <FormMessage tone="error">{error}</FormMessage> : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {can.accept ? (
          <button type="button" className={dealerButton('dark')} onClick={() => open('accept')}>
            Accept
          </button>
        ) : null}
        {can.counter ? (
          <button type="button" className={dealerButton()} onClick={() => open('counter')}>
            Counter
          </button>
        ) : null}
        {can.decline ? (
          <button
            type="button"
            className={dealerButton(can.accept ? 'outline' : 'text')}
            onClick={() => open('decline')}
          >
            {accepted ? 'Cancel agreement' : 'Decline'}
          </button>
        ) : null}
      </div>
      {mode ? (
        <div className="flex flex-col gap-3 border-t pt-3">
          {mode === 'accept' ? (
            <p className="text-sm">
              Accept {amount}? This agrees the price with the buyer. It doesn’t sell the car: record
              the sale from your inventory when it completes.
            </p>
          ) : null}
          {mode === 'decline' && accepted ? (
            <p className="text-sm">
              This offer was accepted. Declining it now cancels the agreement and tells the buyer.
            </p>
          ) : null}
          {mode === 'counter' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`counter-${offerId}`} className="text-sm font-semibold">
                Counteroffer amount (USD)
              </label>
              <input
                id={`counter-${offerId}`}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Enter counter amount"
                value={counter}
                onChange={(e) => setCounter(e.target.value)}
                className={field}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`offer-note-${offerId}`} className="text-sm font-semibold">
              Note to the buyer (optional)
            </label>
            <textarea
              id={`offer-note-${offerId}`}
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={COPY[mode].note}
              className={field}
            />
          </div>
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={pending || (mode === 'counter' && !counter.trim())}
              className={dealerButton('dark')}
              onClick={submit}
            >
              {pending ? 'Saving…' : COPY[mode].submit}
            </button>
            <button type="button" className={dealerButton('text')} onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : error ? (
        <FormMessage tone="error">{error}</FormMessage>
      ) : null}
    </div>
  );
}
