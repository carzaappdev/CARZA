'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  CONDITION_LABELS,
  LISTING_CONDITIONS,
  dealerListingSchema,
  fieldErrors,
} from '@carza/shared';
import { Field, FormMessage, SelectField, useFocusFirstInvalid } from '@/components/auth/fields';
import { CarFields, options, type Catalog } from '@/components/listings/car-fields';
import { createDealerListing, updateDealerListing } from '@/lib/actions/dealer-inventory';
import { useLeaveWarning } from '@/lib/use-leave-warning';
import { dealerButton } from './ui';

type Props = { dealershipId: string; catalog: Catalog } & (
  { mode: 'add' } | { mode: 'edit'; listingId: string; initial: Record<string, string> }
);

/**
 * Add Vehicle / Edit Vehicle: the approved fields (year, make, model, trim, stock number, VIN, mileage,
 * asking price), then the optional facts buyers see on the listing. The server checks every value again
 * and that the car belongs to this dealership.
 */
export function VehicleForm(props: Props) {
  const { dealershipId, catalog, mode } = props;
  const initial = mode === 'edit' ? props.initial : {};
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [unsaved, setUnsaved] = useState(false);
  useLeaveWarning(unsaved);
  const inventory = `/dealer/${dealershipId}/inventory` as Route;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Which button was pressed: Add to Inventory publishes, Save as Draft doesn't.
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const parsed = dealerListingSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      if (mode === 'edit') {
        const result = await updateDealerListing({ ...values, listingId: props.listingId });
        if (!result.ok) return setFormError(result.error.message);
        setUnsaved(false);
        toast.success('Changes saved.');
        return router.refresh();
      }
      const result = await createDealerListing({
        ...values,
        dealershipId,
        publish: submitter?.value !== 'draft',
      });
      if (!result.ok) return setFormError(result.error.message);
      setUnsaved(false);
      // On to its page, where the photos go.
      router.push(`${inventory}/${result.data.id}?added=1` as Route);
    });
  }

  const value = (name: string) => initial[name] ?? '';
  return (
    <form
      method="post"
      ref={formRef}
      onChange={() => setUnsaved(true)}
      onSubmit={onSubmit}
      noValidate
      className="flex max-w-2xl flex-col gap-4"
    >
      <CarFields
        catalog={catalog}
        initial={initial}
        errors={errors}
        detailsOpen={mode === 'edit'}
        afterTrim={
          <Field
            label="Stock number"
            name="stockNumber"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Stock number"
            defaultValue={value('stockNumber')}
            required
            error={errors.stockNumber}
          />
        }
        detailsFirst={
          <SelectField
            label="Condition"
            name="condition"
            placeholder="Used"
            options={options(
              LISTING_CONDITIONS.filter((c) => c !== 'used'),
              CONDITION_LABELS,
            )}
            defaultValue={value('condition') === 'used' ? '' : value('condition')}
            error={errors.condition}
          />
        }
      />

      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {mode === 'edit' ? (
          <button
            type="submit"
            disabled={pending}
            className={dealerButton('dark', 'min-h-11 px-4')}
          >
            {pending ? 'Saving…' : 'Save Changes'}
          </button>
        ) : (
          <>
            <button
              type="submit"
              value="publish"
              disabled={pending}
              className={dealerButton('dark', 'min-h-11 px-4')}
            >
              {pending ? 'Saving…' : 'Add to Inventory'}
            </button>
            <button
              type="submit"
              value="draft"
              disabled={pending}
              className={dealerButton('outline', 'min-h-11 px-4')}
            >
              Save as Draft
            </button>
          </>
        )}
        <Link href={inventory} className={dealerButton('outline', 'min-h-11 px-4')}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
