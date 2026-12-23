'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import { fieldErrors, partsShopSchema, type PartCategory } from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { updatePartsShop } from '@/lib/actions/shop';
import { useLeaveWarning } from '@/lib/use-leave-warning';
import { CategoryChecks, PART_CHOICES, checkedCategories } from './category-checks';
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
  const [unsaved, setUnsaved] = useState(false);
  useLeaveWarning(unsaved);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      ...(Object.fromEntries(form) as Record<string, string>),
      categories: checkedCategories(form),
      dealershipId,
    };
    const parsed = partsShopSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await updatePartsShop(values);
      if (!result.ok) return setFormError(result.error.message);
      setUnsaved(false);
      toast.success('Saved. Your shop page is up to date.');
      router.refresh();
    });
  }

  return (
    <form
      method="post"
      ref={formRef}
      onChange={() => setUnsaved(true)}
      onSubmit={onSubmit}
      noValidate
      className="flex max-w-2xl flex-col gap-5"
    >
      <Field
        label="Shop name"
        name="name"
        defaultValue={initial.name}
        readOnly
        aria-readonly
        className="bg-muted/50 text-muted-foreground"
        hint="This is the name CARZA approved. Contact CARZA to change it."
      />
      <CategoryChecks
        legend="Parts you sell"
        choices={PART_CHOICES}
        checked={initial.categories}
        error={errors.categories}
        columns
      />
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
