'use client';

import { useMemo, useState, useSyncExternalStore, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MailCheckIcon } from 'lucide-react';
import {
  DEALER_DRAFT_KEY,
  DEALER_LOT_SIZES,
  LOT_SIZE_LABELS,
  US_STATES,
  authErrorMessage,
  dealerAccountSchema,
  dealerApplicationDraft,
  dealerApplicationSchema,
  fieldErrors,
} from '@carza/shared';
import {
  Field,
  FormMessage,
  PasswordField,
  SelectField,
  SubmitButton,
  useFocusFirstInvalid,
} from '@/components/auth/fields';
import { submitDealerApplication, updateDealerApplication } from '@/lib/actions/dealer';
import { createClient } from '@/lib/supabase/browser';
import { AccessNote, AccessPanel } from './access';
import { OPTIONAL, textareaClass } from './ui';

const LOT_OPTIONS = DEALER_LOT_SIZES.map((size) => [size, LOT_SIZE_LABELS[size]] as const);

// What someone typed on Create Dealer Account, kept in this tab only and never with the passwords. If
// their email already has a Carza account no new one is made, so they log in instead and find the
// application filled in rather than lost.
const KEPT_ANSWERS = 'carza:dealer-application';
const neverChanges = () => () => {};

function keepAnswers(values: Record<string, string>) {
  try {
    sessionStorage.setItem(KEPT_ANSWERS, JSON.stringify(dealerApplicationDraft(values)));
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
    const answers = dealerApplicationDraft(JSON.parse(text) as Record<string, unknown>);
    return Object.keys(answers).length ? answers : null;
  } catch {
    return null;
  }
}

const ACKNOWLEDGMENTS = [
  ['validLicense', 'I confirm this dealership has an active, valid dealer license.'],
  ['authorized', 'I am authorized to submit this application on the dealership’s behalf.'],
  [
    'agreeReview',
    'I understand CARZA will review this application and may request more information, reject it, or revoke dealer access later.',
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
 * The dealership application: the fields on the approved Create Dealer Account screen. Submitting never
 * opens Dealer Tools; it puts the dealership in Carza's review queue.
 */
export function DealerApplicationForm(props: Props) {
  const { mode } = props;
  // Only someone applying with an account they already have gets their earlier answers back.
  const keptText = useSyncExternalStore(
    neverChanges,
    () => (mode === 'member' ? keptAnswers() : null),
    () => null,
  );
  const kept = useMemo(() => readAnswers(keptText), [keptText]);
  const initial = kept ?? props.initial ?? {};
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      ...(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const schema = mode === 'account' ? dealerAccountSchema : dealerApplicationSchema;
    const parsed = schema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);

    startTransition(async () => {
      if (mode === 'account') return createAccount(values);
      const result =
        mode === 'edit'
          ? await updateDealerApplication({ ...values, dealershipId: props.dealershipId })
          : await submitDealerApplication(values);
      if (!result.ok) return setFormError(result.error.message);
      forgetAnswers();
      router.push('/dealer/application');
      router.refresh();
    });
  }

  /**
   * Creates the login. The application travels with the new account as a draft and is submitted by the
   * server the first time the person arrives signed in, which (where email confirmation is on) is after
   * they have proved the business email is theirs.
   */
  async function createAccount(values: Record<string, string>) {
    const { email, password, representativeName } = dealerAccountSchema.parse(values);
    const { data, error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: representativeName.slice(0, 60),
          [DEALER_DRAFT_KEY]: dealerApplicationDraft(values),
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/dealer&from=signup`,
      },
    });
    if (data.session) {
      router.push('/dealer');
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
        title="01 / Dealership information"
        hint="Enter the details printed on your official dealer license."
      >
        <Field
          label="Legal dealership name *"
          name="legalName"
          autoComplete="organization"
          placeholder="Example Motors LLC"
          defaultValue={value('legalName')}
          required
          error={errors.legalName}
        />
        <Field
          label={<>Public dealership name{OPTIONAL}</>}
          name="publicName"
          placeholder="Example Motors"
          defaultValue={value('publicName')}
          error={errors.publicName}
        />
        <SelectField
          label="Dealer license state *"
          name="licenseState"
          placeholder="Select the issuing state"
          options={US_STATES}
          defaultValue={value('licenseState')}
          required
          error={errors.licenseState}
        />
        <Field
          label="Dealer license number *"
          name="licenseNumber"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="License number"
          defaultValue={value('licenseNumber')}
          required
          error={errors.licenseNumber}
        />
        <Field
          label="Licensed business address *"
          name="addressLine1"
          autoComplete="address-line1"
          placeholder="Street address"
          defaultValue={value('addressLine1')}
          required
          error={errors.addressLine1}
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
          hint="We fill in the city and state from the ZIP code."
        />
        <Field
          label="Business phone *"
          name="phone"
          type="tel"
          autoComplete="tel"
          placeholder="(801) 555-0100"
          defaultValue={value('phone')}
          required
          error={errors.phone}
        />
        <SelectField
          label={
            <>
              Lot size <span className="text-muted-foreground font-normal">(vehicle capacity)</span>{' '}
              *
            </>
          }
          name="lotSize"
          placeholder="Select approximate lot capacity"
          options={LOT_OPTIONS}
          defaultValue={value('lotSize')}
          required
          error={errors.lotSize}
          hint="Approximate number of vehicles your dealership can display on-site."
        />
        <Field
          label={<>Dealership website{OPTIONAL}</>}
          name="website"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://yourdealership.com"
          defaultValue={value('website')}
          error={errors.website}
        />
      </AccessPanel>

      <AccessPanel
        title="02 / Authorized representative"
        hint="The owner or a person authorized to establish the dealership’s account."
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
          placeholder="Owner / General Manager"
          defaultValue={value('representativeTitle')}
          required
          error={errors.representativeTitle}
        />
        <Field
          label="Business email *"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@dealership.com"
          defaultValue={value('email')}
          required
          error={errors.email}
          hint={
            mode === 'account'
              ? 'You’ll log in with this address, and CARZA will write to you here.'
              : 'CARZA will write to the dealership here.'
          }
        />
      </AccessPanel>

      {mode === 'account' ? (
        <AccessPanel
          title="03 / Create login credentials"
          hint={
            <>
              Set up credentials for the primary dealership administrator. The account will remain{' '}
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
        title={`${mode === 'account' ? '04' : '03'} / Eligibility & verification`}
        hint="CARZA checks every dealership before Dealer Tools are switched on."
      >
        <AccessNote>
          <strong>Required for approval</strong>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            <li>Active dealer license and issuing state</li>
            <li>Business registration</li>
            <li>Proof that the applicant is authorized</li>
            <li>Additional documents if needed to validate the dealership</li>
          </ul>
          <p className="mt-2">
            {mode === 'edit'
              ? 'Add or replace documents on your application page.'
              : 'You’ll upload these on a private page right after this step. Only you and CARZA’s reviewers can open them.'}
          </p>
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
        CARZA as soon as you do, and you can then add your verification documents.
      </p>
      <p className="text-muted-foreground text-sm">
        Nothing yet? Check spam. If this email already has a CARZA account, no email is sent:{' '}
        <Link
          href="/dealer/login"
          className="text-foreground font-semibold underline underline-offset-4"
        >
          Log in
        </Link>{' '}
        with that account and your answers will be waiting.
      </p>
    </div>
  );
}
