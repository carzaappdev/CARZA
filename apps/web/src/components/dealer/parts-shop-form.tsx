'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  PART_CATEGORIES,
  PART_CATEGORY_LABELS,
  fieldErrors,
  partsShopSchema,
  type PartCategory,
} from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { updatePartsShop } from '@/lib/actions/shop';
import { OPTIONAL, dealerButton, textareaClass } from './ui';

type Page = {
  name: string;
  categories: PartCategory[];
  description: string;
  phone: string;
  postalCode: string;
};

/**
 * What members see on an approved parts business's shop page: what it sells, what it says about
 * itself, where it is based, and a phone number if it wants one shown. The name is not here to change
 * (it is what CARZA approved), and the logo, cover image and website are the business's, in Settings.
 */
export function PartsShopForm({
  dealershipId,
  initial,
  place,
}: {
  dealershipId: string;
  initial: Page;
  /** "Austin, TX": where the saved ZIP code puts the business. */
  place: string;
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      ...(Object.fromEntries(form) as Record<string, string>),
      // Several boxes share the one name.
      categories: form.getAll('categories').filter((v): v is string => typeof v === 'string'),
      dealershipId,
    };
    const parsed = partsShopSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await updatePartsShop(values);
      if (!result.ok) return setFormError(result.error.message);
      toast.success('Saved. Your shop page is up to date.');
      router.refresh();
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-5">
      <Field
        label="Shop name"
        name="name"
        defaultValue={initial.name}
        readOnly
        aria-readonly
        className="bg-muted/50 text-muted-foreground"
        hint="This is the name CARZA approved. Contact CARZA to change it."
      />
      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={errors.categories ? 'categories-error' : undefined}
      >
        <legend className="mb-2 text-sm font-bold">Parts you sell</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PART_CATEGORIES.map((category) => (
            <label key={category} className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                name="categories"
                value={category}
                defaultChecked={initial.categories.includes(category)}
                aria-invalid={errors.categories ? true : undefined}
                className="accent-foreground mt-0.5 size-5 shrink-0"
              />
              <span className="font-semibold">{PART_CATEGORY_LABELS[category]}</span>
            </label>
          ))}
        </div>
        {errors.categories ? (
          <p id="categories-error" className="text-destructive text-sm">
            {errors.categories}
          </p>
        ) : null}
      </fieldset>
      <div className="flex flex-col gap-2">
        <label htmlFor="description" className="text-sm font-semibold">
          About your shop{OPTIONAL}
        </label>
        <textarea
          id="description"
          name="description"
          rows={4}
          maxLength={2000}
          defaultValue={initial.description}
          placeholder="What you stock, the makes and brands you know, how you ship."
          aria-invalid={errors.description ? true : undefined}
          className={textareaClass}
        />
        {errors.description ? (
          <p className="text-destructive text-sm">{errors.description}</p>
        ) : null}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label={<>Phone on your shop page{OPTIONAL}</>}
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={initial.phone}
          error={errors.phone}
          hint="Leave it blank and your page shows no phone number."
        />
        <Field
          label="ZIP code"
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          defaultValue={initial.postalCode}
          required
          error={errors.postalCode}
          hint={`Your page says “Based in ${place}”.`}
        />
      </div>

      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <button
        type="submit"
        disabled={pending}
        className={dealerButton('dark', 'min-h-11 self-start px-4')}
      >
        {pending ? 'Saving…' : 'Save Shop Page'}
      </button>
    </form>
  );
}
