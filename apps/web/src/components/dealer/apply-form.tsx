'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { dealerApplicationSchema, fieldErrors } from '@carza/shared';
import { Field, FormMessage, SubmitButton, useFocusFirstInvalid } from '@/components/auth/fields';
import { applyForDealership } from '@/lib/actions/dealer';

/** The dealership application. Submitting creates a pending dealership owned by the applicant. */
export function DealerApplyForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      ...Object.fromEntries(new FormData(event.currentTarget)),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const parsed = dealerApplicationSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await applyForDealership(values);
      if (!result.ok) return setFormError(result.error.message);
      router.push(`/dealer/${result.data.id}` as Route);
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <Field
        label="Dealership name"
        name="name"
        autoComplete="organization"
        required
        error={errors.name}
      />
      <Field
        label="Street address"
        name="addressLine1"
        autoComplete="address-line1"
        required
        error={errors.addressLine1}
      />
      <Field
        label="Suite or unit (optional)"
        name="addressLine2"
        autoComplete="address-line2"
        error={errors.addressLine2}
      />
      <Field
        label="ZIP code"
        name="postalCode"
        inputMode="numeric"
        autoComplete="postal-code"
        maxLength={5}
        required
        error={errors.postalCode}
        hint="We fill in the city and state from this."
      />
      <Field
        label="Phone"
        name="phone"
        type="tel"
        autoComplete="tel"
        required
        error={errors.phone}
      />
      <Field
        label="Contact email (optional)"
        name="email"
        type="email"
        autoComplete="email"
        error={errors.email}
      />
      <Field
        label="Website (optional)"
        name="website"
        type="url"
        placeholder="https://"
        error={errors.website}
      />
      <Field
        label="About the dealership (optional)"
        name="description"
        maxLength={600}
        error={errors.description}
      />
      <SubmitButton pending={pending}>Send application</SubmitButton>
      <p className="text-muted-foreground text-xs leading-relaxed">
        Your dealership stays private until Carza reviews and verifies it. You can set up while you
        wait.
      </p>
    </form>
  );
}
