'use client';

import { useMemo, useState, useSyncExternalStore, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MailCheckIcon } from 'lucide-react';
import {
  SERVICE_CATEGORIES,
  SERVICE_DRAFT_KEY,
  US_STATES,
  authErrorMessage,
  fieldErrors,
  serviceAccountSchema,
  serviceApplicationDraft,
  serviceApplicationSchema,
  serviceCategoriesFromField,
} from '@carza/shared';
import {
  Field,
  FormMessage,
  PasswordField,
  SelectField,
  SubmitButton,
  useFocusFirstInvalid,
} from '@/components/auth/fields';
import { submitServiceApplication, updateServiceApplication } from '@/lib/actions/shop';
import { createClient } from '@/lib/supabase/browser';
import { AccessNote, AccessPanel } from './access';
import { OPTIONAL, textareaClass } from './ui';

// What someone typed on Create Service Account, kept in this tab only and never with the passwords. If
// their email already has a Carza account no new one is made, so they log in instead and find the
// application filled in rather than lost.
const KEPT_ANSWERS = 'carza:service-application';
const neverChanges = () => () => {};

function keepAnswers(values: Record<string, unknown>) {
  try {
    sessionStorage.setItem(KEPT_ANSWERS, JSON.stringify(serviceApplicationDraft(values)));
  } catch {
    // Private browsing or a full store: they retype, nothing else is lost.
  }
}

function keptAnswers() {
  try {
    return sessionStorage.getItem(KEPT_ANSWERS);
  } catch {
    return null;
  }
}

function forgetAnswers() {
  try {
    sessionStorage.removeItem(KEPT_ANSWERS);
  } catch {
    // Nothing was kept.
  }
}

/** The kept answers as form values, or null if there are none or they can't be read. */
function readAnswers(text: string | null): Record<string, string> | null {
  if (!text) return null;
  try {
    const answers = serviceApplicationDraft(JSON.parse(text) as Record<string, unknown>);
    return Object.keys(answers).length ? answers : null;
  } catch {
    return null;
  }
}

const ACKNOWLEDGMENTS = [
  ['authorized', 'I am authorized to submit this application on the business’s behalf.'],
  [
    'agreeReview',
    'I understand CARZA will review this application and may request more information, reject it, or remove the listing later.',
  ],
] as const;

type Props =
  /** Signed out: creates the login as well. The application is sent once the email is confirmed. */
  | { mode: 'account'; initial?: Record<string, string> }
  /** Signed in already: applies with the account they have. */
  | { mode: 'member'; initial?: Record<string, string> }
  /** Correcting an open application and sending it back to Carza. */
  | { mode: 'edit'; dealershipId: string; initial: Record<string, string> };

/**
 * A service shop's application. Submitting never lists the shop or opens Service Tools: it puts the
 * shop in Carza's review queue. What is asked under "Your business" stays between the shop and Carza;
 * what is asked under "Your listing" is what members see once Carza approves it.
 */
export function ServiceApplicationForm(props: Props) {
  const { mode } = props;
  // Only someone applying with an account they already have gets their earlier answers back.
  const keptText = useSyncExternalStore(
    neverChanges,
    () => (mode === 'member' ? keptAnswers() : null),
    () => null,
  );
  const kept = useMemo(() => readAnswers(keptText), [keptText]);
  const initial = kept ?? props.initial ?? {};
  const chosen = serviceCategoriesFromField(initial.categories);
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      ...(Object.fromEntries(form) as Record<string, string>),
      // Several boxes share the one name.
      categories: form.getAll('categories').filter((v): v is string => typeof v === 'string'),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const schema = mode === 'account' ? serviceAccountSchema : serviceApplicationSchema;
    const parsed = schema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);

    startTransition(async () => {
      if (mode === 'account') return createAccount(values);
      const result =
        mode === 'edit'
          ? await updateServiceApplication({ ...values, dealershipId: props.dealershipId })
          : await submitServiceApplication(values);
      if (!result.ok) return setFormError(result.error.message);
      forgetAnswers();
      router.push('/service-shop/application');
      router.refresh();
    });
  }

  /**
   * Creates the login. The application travels with the new account as a draft and is submitted by the
   * server the first time the person arrives signed in, which (where email confirmation is on) is after
   * they have proved the business email is theirs.
   */
  async function createAccount(values: Record<string, unknown>) {
    const { email, password, representativeName } = serviceAccountSchema.parse(values);
    const { data, error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: representativeName.slice(0, 60),
          [SERVICE_DRAFT_KEY]: serviceApplicationDraft(values),
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/service-shop&from=signup`,
      },
    });
    if (data.session) {
      router.push('/service-shop');
      return router.refresh();
    }
    // Same neutral answer whether or not the address already has an account (see the member sign-up).
    const neutral = ['user_already_exists', 'over_email_send_rate_limit'];
    if (error && !neutral.includes(error.code ?? ''))
      return setFormError(authErrorMessage(error.code));
    keepAnswers(values);
    setSentTo(email);
  }

  if (sentTo) return <ConfirmEmail email={sentTo} />;

  const value = (name: string) => initial[name] ?? '';
  return (
    <form
      // The fields take their starting values once, so kept answers arrive as a fresh form.
      key={kept ? 'kept' : 'blank'}
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      <AccessPanel
        title="01 / Your business"
        hint="For CARZA’s review only. None of this is shown to members unless you choose to below."
      >
        <Field
          label="Legal business name *"
          name="legalName"
          autoComplete="organization"
          placeholder="Example Auto Care LLC"
          defaultValue={value('legalName')}
          required
          error={errors.legalName}
        />
        <SelectField
          label="State of registration *"
          name="registrationState"
          placeholder="Select the state"
          options={US_STATES}
          defaultValue={value('registrationState')}
          required
          error={errors.registrationState}
        />
        <Field
          label={<>Business registration or license number{OPTIONAL}</>}
          name="registrationNumber"
          autoCapitalize="characters"
          autoComplete="off"
          defaultValue={value('registrationNumber')}
          error={errors.registrationNumber}
          hint="If your state or city issues one for your trade."
        />
        <Field
          label="Business address *"
          name="addressLine1"
          autoComplete="address-line1"
          placeholder="Street address"
          defaultValue={value('addressLine1')}
          required
          error={errors.addressLine1}
          hint="Where your business is. If you come to your customers, the address you work from."
        />
        <Field
          label={<>Suite or unit{OPTIONAL}</>}
          name="addressLine2"
          autoComplete="address-line2"
          defaultValue={value('addressLine2')}
          error={errors.addressLine2}
        />
        <Field
          label="ZIP code *"
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="5 digits"
          defaultValue={value('postalCode')}
          required
          error={errors.postalCode}
          hint="Places your shop: members find shops by distance from their own ZIP code."
        />
      </AccessPanel>

      <AccessPanel
        title="02 / Your listing"
        hint="What members see once CARZA approves your shop. You can change it later."
      >
        <Field
          label={<>Shop name{OPTIONAL}</>}
          name="publicName"
          placeholder="Example Auto Care"
          defaultValue={value('publicName')}
          error={errors.publicName}
          hint="Left blank, your legal name is used. It can’t be changed after approval."
        />
        <fieldset
          className="flex flex-col gap-2"
          aria-describedby={errors.categories ? 'categories-error' : undefined}
        >
          <legend className="mb-2 text-sm font-semibold">Services you offer *</legend>
          {SERVICE_CATEGORIES.map((service) => (
            <label key={service.slug} className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                name="categories"
                value={service.slug}
                defaultChecked={chosen.includes(service.slug)}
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
            defaultValue={value('description')}
            placeholder="What you do best, the makes you know, how long you’ve been at it."
            className={textareaClass}
          />
          {errors.description ? (
            <p className="text-destructive text-sm">{errors.description}</p>
          ) : null}
        </div>
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            name="showAddress"
            defaultChecked={value('showAddress') === 'on'}
            className="accent-foreground mt-0.5 size-5 shrink-0"
          />
          <span>
            <span className="font-semibold">Show my street address on my listing</span>
            <span className="text-muted-foreground block">
              Leave this off if you come to your customers: only your city and state will show.
            </span>
          </span>
        </label>
        <Field
          label="Phone members can call *"
          name="phone"
          type="tel"
          autoComplete="tel"
          placeholder="(801) 555-0100"
          defaultValue={value('phone')}
          required
          error={errors.phone}
          hint="Shown on your listing. CARZA uses it to reach you too."
        />
        <Field
          label={<>Website{OPTIONAL}</>}
          name="website"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://yourshop.com"
          defaultValue={value('website')}
          error={errors.website}
          hint="Shown on your listing once CARZA has checked it."
        />
      </AccessPanel>

      <AccessPanel
        title="03 / Authorized representative"
        hint="The owner or a person authorized to set up the business’s account."
      >
        <Field
          label="Full name *"
          name="representativeName"
          autoComplete="name"
          placeholder="First and last name"
          defaultValue={value('representativeName')}
          required
          error={errors.representativeName}
        />
        <Field
          label="Job title *"
          name="representativeTitle"
          autoComplete="organization-title"
          placeholder="Owner / Manager"
          defaultValue={value('representativeTitle')}
          required
          error={errors.representativeTitle}
        />
        <Field
          label="Business email *"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@yourshop.com"
          defaultValue={value('email')}
          required
          error={errors.email}
          hint={
            mode === 'account'
              ? 'You’ll log in with this address, and CARZA will write to you here. Members don’t see it.'
              : 'CARZA will write to the business here. Members don’t see it.'
          }
        />
      </AccessPanel>

      {mode === 'account' ? (
        <AccessPanel
          title="04 / Create login credentials"
          hint={
            <>
              Set up credentials for the shop’s main administrator. The account will remain{' '}
              <b className="text-foreground">pending approval</b>.
            </>
          }
        >
          <PasswordField
            label="Password *"
            name="password"
            autoComplete="new-password"
            placeholder="Create a password"
            required
            error={errors.password}
            hint="At least 10 characters, with letters and numbers."
          />
          <PasswordField
            label="Confirm password *"
            name="confirmPassword"
            autoComplete="new-password"
            placeholder="Re-enter password"
            required
            error={errors.confirmPassword}
          />
        </AccessPanel>
      ) : null}

      <AccessPanel
        title={`${mode === 'account' ? '05' : '04'} / Review`}
        hint="CARZA checks every shop before it is listed or Service Tools are switched on."
      >
        <AccessNote>
          Nothing is public until CARZA approves it. If the reviewer needs something more, you’ll be
          asked on your application page and by email.
        </AccessNote>
        {ACKNOWLEDGMENTS.map(([name, text]) => (
          <div key={name} className="flex flex-col gap-1.5">
            <label className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                name={name}
                id={name}
                required
                aria-invalid={errors[name] ? true : undefined}
                aria-describedby={errors[name] ? `${name}-error` : undefined}
                className="accent-foreground mt-0.5 size-5 shrink-0"
              />
              <span>{text}</span>
            </label>
            {errors[name] ? (
              <p id={`${name}-error`} className="text-destructive text-sm">
                {errors[name]}
              </p>
            ) : null}
          </div>
        ))}
        {mode === 'edit' ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="note" className="text-sm font-semibold">
              Note for CARZA{OPTIONAL}
            </label>
            <textarea
              id="note"
              name="note"
              rows={3}
              maxLength={1000}
              placeholder="What you changed, or anything the reviewer should know."
              className={textareaClass}
            />
          </div>
        ) : null}
      </AccessPanel>

      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <SubmitButton pending={pending}>
        {mode === 'account'
          ? 'Create Account & Request Approval'
          : mode === 'edit'
            ? 'Send Back to CARZA'
            : 'Request Approval'}
      </SubmitButton>
      {mode === 'account' ? (
        <p className="text-muted-foreground text-center text-xs leading-relaxed">
          By creating an account you confirm you’re 18 or older and agree to CARZA’s{' '}
          <Link
            href="/terms"
            target="_blank"
            className="text-foreground underline underline-offset-4"
          >
            Terms
          </Link>{' '}
          and{' '}
          <Link
            href="/guidelines"
            target="_blank"
            className="text-foreground underline underline-offset-4"
          >
            Community Guidelines
          </Link>
          .
        </p>
      ) : null}
    </form>
  );
}

/**
 * After creating the login where email confirmation is on: nothing is sent to Carza until they confirm.
 * The same words whether or not the address already has an account, and true in both cases: an
 * address that has one gets no email, so the screen never says one was sent.
 */
function ConfirmEmail({ email }: { email: string }) {
  return (
    <div
      className="flex flex-col items-center gap-4 rounded-2xl border p-6 text-center"
      role="status"
    >
      <span className="bg-success/10 text-success grid size-14 place-items-center rounded-full">
        <MailCheckIcon className="size-7" aria-hidden />
      </span>
      <h2 className="font-display text-xl font-bold tracking-tight">Confirm your business email</h2>
      <p className="text-muted-foreground text-[15px]">
        If <span className="text-foreground font-medium break-all">{email}</span> is new to CARZA, a
        confirmation link is on its way. Open it to confirm the address. Your application goes to
        CARZA as soon as you do.
      </p>
      <p className="text-muted-foreground text-sm">
        Nothing yet? Check spam. If this email already has a CARZA account, no email is sent:{' '}
        <Link
          href="/service-shop/login"
          className="text-foreground font-semibold underline underline-offset-4"
        >
          Log in
        </Link>{' '}
        with that account and your answers will be waiting.
      </p>
    </div>
  );
}
