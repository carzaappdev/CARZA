'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import { fieldErrors, privateListingSchema } from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { OPTIONAL } from '@/components/dealer/ui';
import { Button } from '@/components/ui/button';
import { createPrivateListing, updatePrivateListing } from '@/lib/actions/private-listings';
import { CarFields, type Catalog } from './car-fields';

type Props = { catalog: Catalog; initial: Record<string, string> } & (
  { mode: 'add' } | { mode: 'edit'; listingId: string }
);

/**
 * Sell your car, and the details of a car a member is selling: the car's facts and price, where it is
 * (a ZIP code) and, if the seller wants, a phone number. A new car is saved as a draft; its photos
 * come next, on its own page. The server and the database check every value again, and that the
 * member may sell.
 */
export function SellCarForm(props: Props) {
  const { catalog, initial, mode } = props;
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const parsed = privateListingSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      if (mode === 'edit') {
        const result = await updatePrivateListing({ ...values, listingId: props.listingId });
        if (!result.ok) return setFormError(result.error.message);
        toast.success('Changes saved.');
        return router.refresh();
      }
      const result = await createPrivateListing(values);
      if (!result.ok) return setFormError(result.error.message);
      // On to the car's own page, where the photos go and it is put on sale.
      router.push(`/account/listings/${result.data.id}/edit?added=1` as Route);
    });
  }

  return (
    <form
      method="post"
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      <CarFields
        catalog={catalog}
        initial={initial}
        errors={errors}
        detailsOpen={mode === 'edit'}
        afterPrice={
          <>
            <Field
              label="ZIP code"
              name="postalCode"
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="Where the car is"
              defaultValue={initial.postalCode ?? ''}
              required
              error={errors.postalCode}
              hint="Buyers see the city and an approximate area, never your address."
            />
            <Field
              label={<>Phone{OPTIONAL}</>}
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="Phone number"
              defaultValue={initial.phone ?? ''}
              error={errors.phone}
              hint="Shown to signed-in members while the car is on sale. Leave it blank and buyers reach you in Carza messages."
            />
          </>
        }
      />

      {mode === 'add' ? (
        <p className="text-muted-foreground text-sm">
          Selling several cars a year can take a dealer license. In Utah, for example, it does once
          you offer three or more within 12 months that you’ve owned for less than a year. Check
          your state’s rule.
        </p>
      ) : null}
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Save and add photos'}
        </Button>
        {mode === 'add' ? (
          <Button asChild variant="outline" size="lg">
            <Link href="/account/listings">Cancel</Link>
          </Button>
        ) : null}
      </div>
    </form>
  );
}
