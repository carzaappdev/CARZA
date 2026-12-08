'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  BODY_STYLES,
  BODY_STYLE_LABELS,
  CONDITION_LABELS,
  DRIVETRAINS,
  DRIVETRAIN_LABELS,
  FUEL_TYPES,
  FUEL_TYPE_LABELS,
  LISTING_CONDITIONS,
  TRANSMISSIONS,
  TRANSMISSION_LABELS,
  dealerListingSchema,
  fieldErrors,
} from '@carza/shared';
import { Field, FormMessage, SelectField, useFocusFirstInvalid } from '@/components/auth/fields';
import { createDealerListing, updateDealerListing } from '@/lib/actions/dealer-inventory';
import { dealerButton } from './ui';

type Catalog = {
  makes: { id: number; name: string }[];
  models: { id: number; make_id: number; name: string }[];
};

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((v) => [v, labels[v]] as const);
const OPTIONAL = <span className="text-muted-foreground font-normal"> (optional)</span>;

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
  const [makeId, setMakeId] = useState(initial.makeId ?? '');
  const [pending, startTransition] = useTransition();
  const inventory = `/dealer/${dealershipId}/inventory` as Route;

  const makes = useMemo(() => catalog.makes.map((m) => [String(m.id), m.name] as const), [catalog]);
  const models = useMemo(
    () =>
      catalog.models
        .filter((m) => String(m.make_id) === makeId)
        .map((m) => [String(m.id), m.name] as const),
    [catalog, makeId],
  );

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
        toast.success('Changes saved.');
        return router.refresh();
      }
      const result = await createDealerListing({
        ...values,
        dealershipId,
        publish: submitter?.value !== 'draft',
      });
      if (!result.ok) return setFormError(result.error.message);
      // On to its page, where the photos go.
      router.push(`${inventory}/${result.data.id}?added=1` as Route);
    });
  }

  const value = (name: string) => initial[name] ?? '';
  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Year"
          name="year"
          inputMode="numeric"
          placeholder="Year"
          defaultValue={value('year')}
          required
          error={errors.year}
        />
        <SelectField
          label="Make"
          name="makeId"
          placeholder="Select make"
          options={makes}
          value={makeId}
          onChange={(e) => setMakeId(e.target.value)}
          required
          error={errors.makeId}
        />
        <SelectField
          // Remounts when the make changes, so a model from the old make can't stay selected.
          key={makeId}
          label="Model"
          name="modelId"
          placeholder={makeId ? 'Select model' : 'Select make first'}
          options={models}
          defaultValue={makeId === (initial.makeId ?? '') ? value('modelId') : ''}
          disabled={!makeId}
          required
          error={errors.modelId}
        />
        <Field
          label={<>Trim{OPTIONAL}</>}
          name="trim"
          placeholder="Trim"
          defaultValue={value('trim')}
          error={errors.trim}
        />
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
        <Field
          label={<>VIN{OPTIONAL}</>}
          name="vin"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="17 characters"
          defaultValue={value('vin')}
          error={errors.vin}
        />
        <Field
          label="Mileage"
          name="mileage"
          inputMode="numeric"
          placeholder="Mileage"
          defaultValue={value('mileage')}
          required
          error={errors.mileage}
        />
        <Field
          label="Asking price (USD)"
          name="price"
          inputMode="numeric"
          placeholder="Asking price"
          defaultValue={value('price')}
          required
          error={errors.price}
        />
      </div>

      <details className="rounded-2xl border" open={mode === 'edit'}>
        <summary className="focus-visible:ring-ring/50 cursor-pointer rounded-2xl px-4 py-3.5 text-sm font-bold outline-none focus-visible:ring-[3px]">
          More details <span className="text-muted-foreground font-normal">(optional)</span>
        </summary>
        <div className="grid gap-4 px-4 pb-4 sm:grid-cols-2">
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
          <SelectField
            label="Body style"
            name="bodyStyle"
            placeholder="Not specified"
            options={options(BODY_STYLES, BODY_STYLE_LABELS)}
            defaultValue={value('bodyStyle')}
            error={errors.bodyStyle}
          />
          <SelectField
            label="Drivetrain"
            name="drivetrain"
            placeholder="Not specified"
            options={options(DRIVETRAINS, DRIVETRAIN_LABELS)}
            defaultValue={value('drivetrain')}
            error={errors.drivetrain}
          />
          <SelectField
            label="Transmission"
            name="transmission"
            placeholder="Not specified"
            options={options(TRANSMISSIONS, TRANSMISSION_LABELS)}
            defaultValue={value('transmission')}
            error={errors.transmission}
          />
          <SelectField
            label="Fuel"
            name="fuelType"
            placeholder="Not specified"
            options={options(FUEL_TYPES, FUEL_TYPE_LABELS)}
            defaultValue={value('fuelType')}
            error={errors.fuelType}
          />
          <Field
            label="Exterior color"
            name="exteriorColor"
            defaultValue={value('exteriorColor')}
            error={errors.exteriorColor}
          />
          <Field
            label="Interior color"
            name="interiorColor"
            defaultValue={value('interiorColor')}
            error={errors.interiorColor}
          />
          <div className="flex flex-col gap-2 sm:col-span-2">
            <label htmlFor="description" className="text-sm font-semibold">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={5}
              maxLength={5000}
              defaultValue={value('description')}
              placeholder="What makes this car worth a look: history, options, condition."
              className="border-input placeholder:text-muted-foreground/70 hover:border-foreground/40 focus-visible:border-foreground focus-visible:ring-foreground/10 w-full rounded-2xl border bg-transparent px-4 py-3 text-base transition outline-none focus-visible:ring-4"
            />
            {errors.description ? (
              <p className="text-destructive text-sm">{errors.description}</p>
            ) : null}
          </div>
        </div>
      </details>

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
