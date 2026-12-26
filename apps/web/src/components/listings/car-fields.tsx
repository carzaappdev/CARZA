'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  BODY_STYLES,
  BODY_STYLE_LABELS,
  DRIVETRAINS,
  DRIVETRAIN_LABELS,
  FUEL_TYPES,
  FUEL_TYPE_LABELS,
  TRANSMISSIONS,
  TRANSMISSION_LABELS,
} from '@carza/shared';
import { Field, SelectField } from '@/components/auth/fields';
import { OPTIONAL, textareaClass } from '@/components/dealer/ui';

export type Catalog = {
  makes: { id: number; name: string }[];
  models: { id: number; make_id: number; name: string }[];
};

export const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((v) => [v, labels[v]] as const);

/**
 * The fields of a car for sale, a dealer's or a member's own: year, make, model, trim, VIN, mileage
 * and asking price, then the optional facts buyers see on the listing. What only one kind of seller
 * fills in goes in the slots: after the trim (a dealer's stock number), after the price (where a
 * member's car is), and first among the details (a dealer's condition).
 */
export function CarFields({
  catalog,
  initial,
  errors,
  detailsOpen,
  afterTrim,
  afterPrice,
  detailsFirst,
}: {
  catalog: Catalog;
  /** The car as it is now, by field name, when editing. */
  initial: Record<string, string>;
  errors: Record<string, string>;
  detailsOpen: boolean;
  afterTrim?: ReactNode;
  afterPrice?: ReactNode;
  detailsFirst?: ReactNode;
}) {
  const [makeId, setMakeId] = useState(initial.makeId ?? '');
  const makes = useMemo(() => catalog.makes.map((m) => [String(m.id), m.name] as const), [catalog]);
  const models = useMemo(
    () =>
      catalog.models
        .filter((m) => String(m.make_id) === makeId)
        .map((m) => [String(m.id), m.name] as const),
    [catalog, makeId],
  );
  const value = (name: string) => initial[name] ?? '';

  return (
    <>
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
        {afterTrim}
        <Field
          label={<>VIN{OPTIONAL}</>}
          name="vin"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="17 characters"
          defaultValue={value('vin')}
          hint="Shown publicly on the listing."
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
        {afterPrice}
      </div>

      <details className="rounded-2xl border" open={detailsOpen}>
        <summary className="focus-visible:ring-ring/50 cursor-pointer rounded-2xl px-4 py-3.5 text-sm font-bold outline-none focus-visible:ring-[3px]">
          More details <span className="text-muted-foreground font-normal">(optional)</span>
        </summary>
        <div className="grid gap-4 px-4 pb-4 sm:grid-cols-2">
          {detailsFirst}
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
              className={textareaClass}
            />
            {errors.description ? (
              <p className="text-destructive text-sm">{errors.description}</p>
            ) : null}
          </div>
        </div>
      </details>
    </>
  );
}
