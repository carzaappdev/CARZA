'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  PART_CATEGORIES,
  PART_CATEGORY_LABELS,
  fieldErrors,
  isSameSite,
  partOfferSchema,
  siteHost,
  type PartCategory,
} from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { removePartOffer, savePartOffer } from '@/lib/actions/shop';
import { cardFieldClass, dealerButton } from './ui';

export type PricedPart = { id: number; brand: string; name: string; category: PartCategory };

/**
 * A parts business's own price and link for one part of Carza's catalog: the one it has (`part`, to
 * change or remove), or a new one (`parts`: the catalog parts it hasn't priced yet). The link is the
 * part's page on the business's own website, where a member buys it: the form says so before the
 * server and the database check it. Carza takes no payment: this is a price tag with a link.
 */
export function PartPriceForm({
  dealershipId,
  website,
  part,
  parts = [],
  price = '',
  url = '',
}: {
  dealershipId: string;
  /** The business's website: every link has to be on it. */
  website: string;
  part?: PricedPart;
  parts?: PricedPart[];
  /** The price it has, as it is typed: "675", "89.50". */
  price?: string;
  url?: string;
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const host = siteHost(website);
  // Unique on the page: there is one of these forms for every priced part, and one to add.
  const id = (field: string) => `${field}-${part?.id ?? 'new'}`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = {
      ...(Object.fromEntries(new FormData(form)) as Record<string, string>),
      dealershipId,
      ...(part ? { partId: String(part.id) } : {}),
    };
    const parsed = partOfferSchema.safeParse(values);
    if (!parsed.success) {
      const found = fieldErrors(parsed.error);
      return setErrors(found.partId ? { ...found, partId: 'Choose a part.' } : found);
    }
    if (!isSameSite(parsed.data.url, website))
      return setErrors({ url: `The link must go to a page on your own website (${host}).` });
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await savePartOffer(values);
      if (!result.ok) return setFormError(result.error.message);
      toast.success(part ? 'Price saved.' : 'Price added.');
      if (!part) form.reset();
      router.refresh();
    });
  }

  function remove() {
    if (!part || !window.confirm(`Remove your price from ${part.brand} ${part.name}?`)) return;
    setFormError(null);
    startTransition(async () => {
      const result = await removePartOffer({ dealershipId, partId: part.id });
      if (!result.ok) return setFormError(result.error.message);
      toast.success('Price removed.');
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {part ? null : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('partId')} className="text-xs font-bold">
            Part
          </label>
          <select
            id={id('partId')}
            name="partId"
            defaultValue=""
            aria-invalid={errors.partId ? true : undefined}
            className={cardFieldClass}
          >
            <option value="">Choose a part from the catalog</option>
            {PART_CATEGORIES.map((category) => {
              const inCategory = parts.filter((p) => p.category === category);
              return inCategory.length ? (
                <optgroup key={category} label={PART_CATEGORY_LABELS[category]}>
                  {inCategory.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.brand} {p.name}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
          {errors.partId ? <p className="text-destructive text-xs">{errors.partId}</p> : null}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('price')} className="text-xs font-bold">
            Your price (USD)
          </label>
          <input
            id={id('price')}
            name="price"
            inputMode="decimal"
            autoComplete="off"
            placeholder="249.99"
            defaultValue={price}
            aria-invalid={errors.price ? true : undefined}
            className={cardFieldClass}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={id('url')} className="text-xs font-bold">
            Link to this part on your website
          </label>
          <input
            id={id('url')}
            name="url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder={`https://${host ?? 'yourstore.com'}/products/…`}
            defaultValue={url}
            aria-invalid={errors.url ? true : undefined}
            className={cardFieldClass}
          />
        </div>
      </div>
      {errors.price ? <p className="text-destructive text-xs">{errors.price}</p> : null}
      {errors.url ? <p className="text-destructive text-xs">{errors.url}</p> : null}
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={dealerButton('dark')}>
          {pending ? 'Saving…' : part ? 'Save Price' : 'Add Price'}
        </button>
        {part ? (
          <button type="button" disabled={pending} onClick={remove} className={dealerButton()}>
            Remove
          </button>
        ) : null}
      </div>
    </form>
  );
}
