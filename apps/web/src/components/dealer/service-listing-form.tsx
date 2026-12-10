'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  CLOSED_ALL_WEEK,
  SERVICE_CATEGORIES,
  fieldErrors,
  serviceListingSchema,
  type OpeningHours,
  type ServiceCategorySlug,
} from '@carza/shared';
import { Field, FormMessage, useFocusFirstInvalid } from '@/components/auth/fields';
import { pauseServiceListing, updateServiceListing } from '@/lib/actions/shop';
import { OpeningHoursField, hoursOrNone } from './opening-hours-field';
import { OPTIONAL, dealerButton, textareaClass } from './ui';

type Listing = {
  name: string;
  categories: ServiceCategorySlug[];
  description: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  hours: OpeningHours | null;
};

/**
 * What members see on an approved shop's listing: its services, what it says about itself, the number
 * to call, where it is and when it is open. The name is not here to change (it is what CARZA
 * approved), and the logo, cover image and website are the business's, in Settings.
 */
export function ServiceListingForm({
  dealershipId,
  initial,
  place,
  timeZone,
}: {
  dealershipId: string;
  initial: Listing;
  /** "Austin, TX": where the saved ZIP code puts the shop. */
  place: string;
  /** "CST (America/Chicago)": the clock the opening hours are on. */
  timeZone: string;
}) {
  const router = useRouter();
  const [hours, setHours] = useState<OpeningHours>(initial.hours ?? CLOSED_ALL_WEEK);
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
      hours: hoursOrNone(hours),
    };
    const parsed = serviceListingSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await updateServiceListing(values);
      if (!result.ok) return setFormError(result.error.message);
      toast.success('Saved. Your listing is up to date.');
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
        <legend className="mb-2 text-sm font-bold">Services you offer</legend>
        {SERVICE_CATEGORIES.map((service) => (
          <label key={service.slug} className="flex items-start gap-3 text-sm leading-relaxed">
            <input
              type="checkbox"
              name="categories"
              value={service.slug}
              defaultChecked={initial.categories.includes(service.slug)}
              aria-invalid={errors.categories ? true : undefined}
              className="accent-foreground mt-0.5 size-5 shrink-0"
            />
            <span>
              <span className="font-semibold">{service.title}</span>
              <span className="text-muted-foreground"> · {service.subtitle}</span>
            </span>
          </label>
        ))}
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
          placeholder="What you do best, the makes you know, how long you’ve been at it."
          aria-invalid={errors.description ? true : undefined}
          className={textareaClass}
        />
        {errors.description ? (
          <p className="text-destructive text-sm">{errors.description}</p>
        ) : null}
      </div>
      <Field
        label="Phone members can call"
        name="phone"
        type="tel"
        autoComplete="tel"
        defaultValue={initial.phone}
        required
        error={errors.phone}
      />
      <Field
        label={<>Street address{OPTIONAL}</>}
        name="addressLine1"
        autoComplete="address-line1"
        defaultValue={initial.addressLine1}
        error={errors.addressLine1}
        hint="Shown on your listing. Leave it blank if you come to your customers: only your city and state will show."
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label={<>Suite or unit{OPTIONAL}</>}
          name="addressLine2"
          autoComplete="address-line2"
          defaultValue={initial.addressLine2}
          error={errors.addressLine2}
        />
        <Field
          label="ZIP code"
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          defaultValue={initial.postalCode}
          required
          error={errors.postalCode}
          hint={`Currently ${place}. Members find you by distance from this ZIP code.`}
        />
      </div>
      <OpeningHoursField
        hours={hours}
        onChange={setHours}
        timeZone={timeZone}
        whose="Your shop’s"
        error={errors.hours}
      />

      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <button
        type="submit"
        disabled={pending}
        className={dealerButton('dark', 'min-h-11 self-start px-4')}
      >
        {pending ? 'Saving…' : 'Save Listing'}
      </button>
    </form>
  );
}

/**
 * Takes the listing off Services for now, or puts it back. For the owner and admins; the server and
 * the database check again.
 */
export function PauseListingButton({
  dealershipId,
  paused,
}: {
  dealershipId: string;
  paused: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={dealerButton(paused ? 'dark' : 'outline')}
      onClick={() => {
        if (
          !paused &&
          !window.confirm(
            'Pause your listing? Members won’t find your shop in Services until you put it back. The conversations you already have stay open.',
          )
        )
          return;
        startTransition(async () => {
          const result = await pauseServiceListing({ dealershipId, paused: !paused });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success(
            result.data.paused ? 'Listing paused.' : 'Your listing is back in Services.',
          );
          router.refresh();
        });
      }}
    >
      {pending ? 'Saving…' : paused ? 'Put Listing Back' : 'Pause Listing'}
    </button>
  );
}
