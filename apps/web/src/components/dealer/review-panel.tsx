'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { DealerReviewAction, ShopKind } from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { reviewDealerApplication } from '@/lib/actions/dealer';
import { reviewShopApplication } from '@/lib/actions/shop';
import { cn } from '@/lib/utils';

type Decision = {
  label: string;
  confirm: string;
  needsMessage: boolean;
  strong?: boolean;
  done: string;
};

/** The decisions, worded for what is being reviewed: a dealership, or a shop. */
const decisions = (shop: boolean): Record<DealerReviewAction, Decision> => {
  const noun = shop ? 'shop' : 'dealership';
  return {
    approve: {
      label: 'Approve',
      confirm: `Approve ${noun}`,
      needsMessage: false,
      strong: true,
      done: shop
        ? 'Approved. The shop is listed and its tools are open.'
        : 'Approved. Dealer Tools are open for this dealership.',
    },
    request_info: {
      label: 'Request information',
      confirm: 'Send request',
      needsMessage: true,
      done: 'Sent back to the applicant.',
    },
    decline: {
      label: 'Decline',
      confirm: 'Decline application',
      needsMessage: true,
      done: 'Application declined.',
    },
    suspend: {
      label: 'Suspend',
      confirm: `Suspend ${noun}`,
      needsMessage: true,
      done: shop
        ? 'Suspended. The listing is hidden and the shop’s tools are closed.'
        : 'Suspended. Dealer Tools are closed and its cars are hidden.',
    },
    reinstate: {
      label: 'Reinstate',
      confirm: `Reinstate ${noun}`,
      needsMessage: false,
      strong: true,
      done: 'Reinstated.',
    },
    reopen: {
      label: 'Reopen',
      confirm: 'Reopen application',
      needsMessage: false,
      done: 'Reopened for review.',
    },
    review_website: {
      label: 'Mark website reviewed',
      confirm: 'Show website to the public',
      needsMessage: false,
      done: 'The website link is public again.',
    },
  };
};

const textarea =
  'border-input placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-xl border bg-transparent px-3 py-2.5 text-sm outline-none focus-visible:ring-4';

/**
 * Carza's decision on one dealership, or (with `shop`) on one of a business's shops. Only the
 * decisions that make sense for its current state are offered, and the server checks again: admin
 * only, never for a business the admin belongs to.
 */
export function ReviewPanel({
  dealershipId,
  actions,
  seenVersion,
  shop,
}: {
  dealershipId: string;
  actions: DealerReviewAction[];
  /** The fingerprint of what this screen shows. A decision on anything else is refused. */
  seenVersion: string;
  /** Reviewing this kind of shop rather than the dealership. */
  shop?: ShopKind;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<DealerReviewAction | null>(null);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ACTIONS = decisions(shop !== undefined);
  const noun = shop ? 'shop' : 'dealership';
  const action = chosen ? ACTIONS[chosen] : null;

  function submit() {
    if (!chosen || !action) return;
    if (action.needsMessage && !message.trim())
      return setError(`Say why, so the ${noun} knows what to do next.`);
    setError(null);
    startTransition(async () => {
      const decision = { dealershipId, action: chosen, seenVersion, message, internalNote: note };
      const result = shop
        ? await reviewShopApplication({ ...decision, kind: shop })
        : await reviewDealerApplication(decision);
      if (!result.ok) {
        setError(result.error.message);
        // The application may have changed under the reviewer: show it as it is now.
        if (result.error.code === 'CONFLICT') router.refresh();
        return;
      }
      toast.success(action.done);
      setChosen(null);
      setMessage('');
      setNote('');
      router.refresh();
    });
  }

  if (!actions.length) return null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {actions.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={chosen === key}
            onClick={() => {
              setChosen(chosen === key ? null : key);
              setError(null);
            }}
            className={cn(
              'focus-visible:ring-ring/50 min-h-10 rounded-[10px] border px-3.5 text-sm font-bold outline-none focus-visible:ring-[3px]',
              chosen === key || (chosen === null && ACTIONS[key].strong)
                ? 'bg-foreground text-background border-foreground'
                : 'bg-background',
            )}
          >
            {ACTIONS[key].label}
          </button>
        ))}
      </div>
      {action ? (
        <div className="flex flex-col gap-3 border-t pt-4">
          {chosen === 'review_website' ? null : (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="review-message" className="text-sm font-semibold">
                  Message to the {noun}
                  {action.needsMessage ? ' *' : ' (optional)'}
                </label>
                <textarea
                  id="review-message"
                  rows={3}
                  maxLength={1000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    action.needsMessage ? 'What is missing, or why. They will read this.' : ''
                  }
                  className={textarea}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="review-note" className="text-sm font-semibold">
                  Internal note (optional)
                </label>
                <textarea
                  id="review-note"
                  rows={2}
                  maxLength={1000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={`For CARZA only. The ${noun} never sees this.`}
                  className={textarea}
                />
              </div>
            </>
          )}
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={submit}
              className="bg-foreground text-background focus-visible:ring-ring/50 min-h-11 rounded-[10px] px-4 text-sm font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
            >
              {pending ? 'Saving…' : action.confirm}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setChosen(null)}
              className="text-muted-foreground focus-visible:ring-ring/50 min-h-11 rounded-[10px] px-3 text-sm font-bold outline-none focus-visible:ring-[3px]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
