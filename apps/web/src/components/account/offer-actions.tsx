'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@carza/shared';
import { Button } from '@/components/ui/button';
import { acceptCounteroffer, reviseOffer, withdrawOffer } from '@/lib/actions/dealer-offers';

const field =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus-visible:ring-4';

/**
 * What a buyer can do with an offer of theirs: accept the dealer's counteroffer, come back with a
 * different amount, or withdraw. The dealer is told each time.
 */
export function MyOfferActions({
  offerId,
  can,
  counter,
}: {
  offerId: string;
  can: { accept: boolean; revise: boolean; withdraw: boolean };
  /** The dealer's counteroffer, formatted, when there is one to accept. */
  counter: string | null;
}) {
  const router = useRouter();
  const [revising, setRevising] = useState(false);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<ActionResult<null>>, done: string) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error.message);
        // The dealer may have answered in the meantime: show what is true now.
        if (result.error.code !== 'VALIDATION') router.refresh();
        return;
      }
      toast.success(done);
      setRevising(false);
      setAmount('');
      setMessage('');
      router.refresh();
    });
  }

  if (!can.accept && !can.revise && !can.withdraw)
    return error ? (
      <p role="alert" className="text-destructive text-sm">
        {error}
      </p>
    ) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {can.accept && counter ? (
          <Button
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Accept the dealer’s counteroffer of ${counter}?`)) return;
              run(
                () => acceptCounteroffer({ offerId }),
                'Accepted. The dealer will be in touch to complete the sale.',
              );
            }}
          >
            Accept {counter}
          </Button>
        ) : null}
        {can.revise ? (
          <Button variant="outline" disabled={pending} onClick={() => setRevising(!revising)}>
            {can.accept ? 'Make a new offer' : 'Change offer'}
          </Button>
        ) : null}
        {can.withdraw ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (!window.confirm('Withdraw this offer?')) return;
              run(() => withdrawOffer({ offerId }), 'Offer withdrawn. The dealer has been told.');
            }}
          >
            Withdraw
          </Button>
        ) : null}
      </div>
      {revising ? (
        <div className="flex flex-col gap-3 border-t pt-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`revise-${offerId}`} className="text-sm font-semibold">
              Your new offer (USD)
            </label>
            <input
              id={`revise-${offerId}`}
              inputMode="numeric"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={field}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`revise-note-${offerId}`} className="text-sm font-semibold">
              Note (optional)
            </label>
            <textarea
              id={`revise-note-${offerId}`}
              rows={2}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className={field}
            />
          </div>
          <Button
            className="self-start"
            disabled={pending || !amount.trim()}
            onClick={() =>
              run(
                () => reviseOffer({ offerId, amount, message }),
                'New offer sent. The dealer has been told.',
              )
            }
          >
            {pending ? 'Sending…' : 'Send new offer'}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
