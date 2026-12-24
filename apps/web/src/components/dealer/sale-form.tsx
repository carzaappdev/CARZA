'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  SALE_SOURCES,
  SALE_SOURCE_LABELS,
  fieldErrors,
  formatPrice,
  recordSaleSchema,
  type SaleSource,
} from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { recordListingSale } from '@/lib/actions/dealer-inventory';
import { cn } from '@/lib/utils';
import { dealerButton, textareaClass } from './ui';

/**
 * Record Sale: what the car sold for and where (on CARZA, or elsewhere). It asks once more before it
 * saves, which moves the listing to Past / Sold. The server refuses a second sale for the same car.
 */
export function SaleForm({
  dealershipId,
  listingId,
  title,
  defaultDollars,
  today,
}: {
  dealershipId: string;
  listingId: string;
  /** The car, as the question names it: "2022 Porsche 911". */
  title: string;
  /** What the sale price starts at: the asking price. */
  defaultDollars: number;
  /** YYYY-MM-DD in the dealership's time zone: the latest day a sale can be dated. */
  today: string;
}) {
  const router = useRouter();
  const [source, setSource] = useState<SaleSource>('carza');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inventory = `/dealer/${dealershipId}/inventory` as Route;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    // Sold today means sold now: only an earlier day is sent as a date.
    const values = { ...form, soldOn: form.soldOn === today ? '' : form.soldOn, listingId, source };
    const parsed = recordSaleSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    const sale = `${SALE_SOURCE_LABELS[source]} · ${formatPrice(parsed.data.amount * 100)}`;
    if (!window.confirm(`Record this sale?\n\n${title}\n${sale}`)) return;
    startTransition(async () => {
      const result = await recordListingSale(values);
      if (!result.ok) return setFormError(result.error.message);
      toast.success('Sale recorded. The car is in Past / Sold.');
      router.push(`${inventory}?tab=sold` as Route);
      router.refresh();
    });
  }

  return (
    <form
      method="post"
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="flex max-w-xl flex-col gap-4"
    >
      <Field
        label="Sale price (USD)"
        name="amount"
        inputMode="numeric"
        defaultValue={String(defaultDollars)}
        required
        error={errors.amount}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-bold">Where did the sale happen?</legend>
        <div className="grid grid-cols-2 gap-2">
          {SALE_SOURCES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={source === option}
              onClick={() => setSource(option)}
              className={cn(
                'focus-visible:ring-ring/50 min-h-12 rounded-[10px] border px-2 text-sm font-semibold outline-none focus-visible:ring-[3px]',
                source === option
                  ? 'bg-foreground text-background border-foreground'
                  : 'bg-background',
              )}
            >
              {SALE_SOURCE_LABELS[option]}
            </button>
          ))}
        </div>
      </fieldset>
      <Field
        label="Sale date"
        name="soldOn"
        type="date"
        defaultValue={today}
        max={today}
        error={errors.soldOn}
      />
      <div className="flex flex-col gap-2">
        <label htmlFor="note" className="text-sm font-semibold">
          Note <span className="text-muted-foreground font-normal">(optional)</span>
        </label>
        <textarea
          id="note"
          name="note"
          rows={2}
          maxLength={500}
          placeholder="For your records only."
          className={textareaClass}
        />
      </div>
      <p className="text-muted-foreground text-sm">
        Saving moves this listing to Past / Sold and removes it from active inventory. If a sale was
        a mistake, the owner or an admin can undo it on the car’s page.
      </p>
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="submit" disabled={pending} className={dealerButton('dark', 'min-h-11 px-4')}>
          {pending ? 'Saving…' : 'Record Sale'}
        </button>
        <Link href={inventory} className={dealerButton('outline', 'min-h-11 px-4')}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
