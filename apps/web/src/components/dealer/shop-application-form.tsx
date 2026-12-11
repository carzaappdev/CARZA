'use client';

import { useState, useTransition, type FormEvent } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import {
  PARTS_DRAFT_KEY,
  SERVICE_DRAFT_KEY,
  US_STATES,
  authErrorMessage,
  categoriesFromField,
  fieldErrors,
  partsAccountSchema,
  partsAdditionSchema,
  partsApplicationDraft,
  partsApplicationSchema,
  serviceAccountSchema,
  serviceAdditionSchema,
  serviceApplicationDraft,
  serviceApplicationSchema,
  type ShopKind,
} from '@carza/shared';
import {
  Field,
  FormMessage,
  PasswordField,
  SelectField,
  SubmitButton,
  useFocusFirstInvalid,
} from '@/components/auth/fields';
import {
  addShopToBusiness,
  submitShopApplication,
  updateShopApplication,
} from '@/lib/actions/shop';
import { createClient } from '@/lib/supabase/browser';
import { AccessNote, AccessPanel } from './access';
import { ConfirmEmail, useKeptAnswers } from './application-signup';
import {
  CategoryChecks,
  type Choice,
  PART_CHOICES,
  SERVICE_CHOICES,
  checkedCategories,
} from './category-checks';
import { OPTIONAL, textareaClass } from './ui';

/**
 * What differs between the kinds of shop that apply with this form: where it lives, what it validates
 * with, what the business ticks, and the words on the panel members will see.
 */
type Kind = {
  area: string;
  /** What someone typed on Create Account, kept in this tab only (see useKeptAnswers). */
  keptAnswers: string;
  /** The application a new account carries until its email is confirmed: where, and what of it. */
  draftKey: string;
  draft: (input: Record<string, unknown>) => Record<string, string>;
  application: z.ZodType;
  account: z.ZodType<{ email: string; password: string; representativeName: string }>;
  /** What a shop added to a business is asked: the shop, and who is applying. */
  addition: z.ZodType;
  /** What the business ticks: the services it offers, or the kinds of part it sells. */
  choices: readonly Choice[];
  /** The one thing the business decides to show or not: its street address, or its phone number. */
  shows: { name: string; title: string; hint: string; beforePhone: boolean };
  websiteRequired: boolean;
  words: {
    legalName: string;
    address: string;
    zip: string;
    panel: string;
    panelHint: string;
    shopName: string;
    choose: string;
    about: string;
    phone: string;
    phoneHint: string;
    website: string;
    websiteHint: string;
    email: string;
    review: string;
  };
  /** For a shop added to a business: its own phone number, which its listing or page shows. */
  ownPhone: { label: string; hint: string; required: boolean };
};

const KINDS: Record<ShopKind, Kind> = {
  service: {
    area: '/service-shop',
    keptAnswers: 'carza:service-application',
    draftKey: SERVICE_DRAFT_KEY,
    draft: serviceApplicationDraft,
    application: serviceApplicationSchema,
    account: serviceAccountSchema,
    addition: serviceAdditionSchema,
    choices: SERVICE_CHOICES,
    shows: {
      name: 'showAddress',
      title: 'Show my street address on my listing',
      hint: 'Leave this off if you come to your customers: only your city and state will show.',
      beforePhone: true,
    },
    websiteRequired: false,
    words: {
      legalName: 'Example Auto Care LLC',
      address: 'Where your business is. If you come to your customers, the address you work from.',
      zip: 'Places your shop: members find shops by distance from their own ZIP code.',
      panel: 'Your listing',
      panelHint: 'What members see once CARZA approves your shop. You can change it later.',
      shopName: 'Example Auto Care',
      choose: 'Services you offer',
      about: 'What you do best, the makes you know, how long you’ve been at it.',
      phone: 'Phone members can call',
      phoneHint: 'Shown on your listing. CARZA uses it to reach you too.',
      website: 'https://yourshop.com',
      websiteHint: 'Shown on your listing once CARZA has checked it.',
      email: 'you@yourshop.com',
      review: 'CARZA checks every shop before it is listed or Service Tools are switched on.',
    },
    ownPhone: { label: 'Phone members can call', hint: 'Shown on your listing.', required: true },
  },
  parts: {
    area: '/parts-shop',
    keptAnswers: 'carza:parts-application',
    draftKey: PARTS_DRAFT_KEY,
    draft: partsApplicationDraft,
    application: partsApplicationSchema,
    account: partsAccountSchema,
    addition: partsAdditionSchema,
    choices: PART_CHOICES,
    shows: {
      name: 'showPhone',
      title: 'Show this phone number on my shop page',
      hint: 'Leave this off if customers should reach you through your website.',
      beforePhone: false,
    },
    websiteRequired: true,
    words: {
      legalName: 'Example Performance Parts LLC',
      address: 'Where your business is.',
      zip: 'Your shop page says where you are based: the city and state of this ZIP code.',
      panel: 'Your shop page',
      panelHint: 'What members see once CARZA approves your business. You can change it later.',
      shopName: 'Example Performance Parts',
      choose: 'Parts you sell',
      about: 'What you stock, the makes and brands you know, how you ship.',
      phone: 'Business phone',
      phoneHint: 'How CARZA reaches you.',
      website: 'https://yourstore.com',
      websiteHint:
        'Where members buy. Every price you post links to a page on this site. Shown once CARZA has checked it.',
      email: 'you@yourstore.com',
      review:
        'CARZA checks every parts business before its page is public or Parts Tools are switched on.',
    },
    ownPhone: {
      label: 'Phone',
      hint: 'Shown on your shop page. Leave it blank if customers should reach you through your website.',
      required: false,
    },
  },
};

const ACKNOWLEDGMENTS = [
  ['authorized', 'I am authorized to submit this application on the business’s behalf.'],
  [
    'agreeReview',
    'I understand CARZA will review this application and may request more information, reject it, or remove the listing later.',
  ],
] as const;

type Mode =
  /** Signed out: creates the login as well. The application is sent once the email is confirmed. */
  | { mode: 'account'; initial?: Record<string, string> }
  /** Signed in already: applies with the account they have. */
  | { mode: 'member'; initial?: Record<string, string> }
  /** Adding this kind of shop to a business the person owns, named `addedTo`. */
  | { mode: 'add'; dealershipId: string; addedTo: string; initial?: Record<string, string> }
  /**
   * Correcting an open application and sending it back to Carza. `addedTo` names the business when
   * the shop was added to one.
   */
  | { mode: 'edit'; dealershipId: string; addedTo?: string; initial: Record<string, string> };

/**
 * A shop's application (a service shop's or a parts business's). Submitting never makes anything
 * public or opens the shop's tools: it puts the shop in Carza's review queue. What is asked under
 * "Your business" stays between the shop and Carza; what is asked on the second panel is what members
 * see once Carza approves it.
 *
 * A shop added to a business Carza already knows gets the shorter form: nothing about the business
 * itself (Carza has it, and it is the business's settings that change it), and the shop's own
 * address and phone number in place of the business's.
 */
export function ShopApplicationForm(props: { kind: ShopKind } & Mode) {
  const { mode } = props;
  const K = KINDS[props.kind];
  const { words } = K;
  const dealershipId = 'dealershipId' in props ? props.dealershipId : undefined;
  const addedTo = 'addedTo' in props ? props.addedTo : undefined;
  const added = addedTo !== undefined;
  // Only someone applying with an account they already have gets their earlier answers back.
  const { kept, keep, forget } = useKeptAnswers(K.keptAnswers, K.draft, mode === 'member');
  const initial = kept ?? props.initial ?? {};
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
      categories: checkedCategories(form),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      dealershipId,
    };
    const schema = added ? K.addition : mode === 'account' ? K.account : K.application;
    const parsed = schema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);

    startTransition(async () => {
      if (mode === 'account') return createAccount(values);
      const result =
        mode === 'add'
          ? await addShopToBusiness(props.kind, values)
          : mode === 'edit'
            ? await updateShopApplication(props.kind, values)
            : await submitShopApplication(props.kind, values);
      if (!result.ok) return setFormError(result.error.message);
      forget();
      const which = dealershipId ? `?d=${dealershipId}` : '';
      router.push(`${K.area}/application${which}` as Route);
      router.refresh();
    });
  }

  /**
   * Creates the login. The application travels with the new account as a draft and is submitted by the
   * server the first time the person arrives signed in, which (where email confirmation is on) is after
   * they have proved the business email is theirs.
   */
  async function createAccount(values: Record<string, unknown>) {
    const { email, password, representativeName } = K.account.parse(values);
    const { data, error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: representativeName.slice(0, 60),
          [K.draftKey]: K.draft(values),
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${K.area}&from=signup`,
      },
    });
    if (data.session) {
      router.push(K.area as Route);
      return router.refresh();
    }
    // Same neutral answer whether or not the address already has an account (see the member sign-up).
    const neutral = ['user_already_exists', 'over_email_send_rate_limit'];
    if (error && !neutral.includes(error.code ?? ''))
      return setFormError(authErrorMessage(error.code));
    keep(values);
    setSentTo(email);
  }

  if (sentTo) return <ConfirmEmail email={sentTo} login={`${K.area}/login` as Route} />;

  const value = (name: string) => initial[name] ?? '';
  const shows = (
    <label className="flex items-start gap-3 text-sm leading-relaxed">
      <input
        type="checkbox"
        name={K.shows.name}
        defaultChecked={value(K.shows.name) === 'on'}
        className="accent-foreground mt-0.5 size-5 shrink-0"
      />
      <span>
        <span className="font-semibold">{K.shows.title}</span>
        <span className="text-muted-foreground block">{K.shows.hint}</span>
      </span>
    </label>
  );
  const registrationNumber = (
    <Field
      label={<>Business registration or license number{OPTIONAL}</>}
      name="registrationNumber"
      autoCapitalize="characters"
      autoComplete="off"
      defaultValue={value('registrationNumber')}
      error={errors.registrationNumber}
      hint="If your state or city issues one for your trade."
    />
  );
  return (
    <form
      // The fields take their starting values once, so kept answers arrive as a fresh form.
      key={kept ? 'kept' : 'blank'}
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      {added ? (
        <AccessPanel
          title="01 / Your business"
          hint={
            <>
              This shop will be part of <b className="text-foreground">{addedTo}</b>, under the same
              login and team. CARZA already has that business’s legal name, address and contact
              details, and they stay as they are.
            </>
          }
        >
          {registrationNumber}
        </AccessPanel>
      ) : (
        <AccessPanel
          title="01 / Your business"
          hint="For CARZA’s review only. None of this is shown to members unless you choose to below."
        >
          <Field
            label="Legal business name *"
            name="legalName"
            autoComplete="organization"
            placeholder={words.legalName}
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
          {registrationNumber}
          <Field
            label="Business address *"
            name="addressLine1"
            autoComplete="address-line1"
            placeholder="Street address"
            defaultValue={value('addressLine1')}
            required
            error={errors.addressLine1}
            hint={words.address}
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
            hint={words.zip}
          />
        </AccessPanel>
      )}

      <AccessPanel title={`02 / ${words.panel}`} hint={words.panelHint}>
        <Field
          label={<>Shop name{OPTIONAL}</>}
          name="publicName"
          placeholder={added ? undefined : words.shopName}
          defaultValue={value('publicName')}
          error={errors.publicName}
          hint={`Left blank, your ${added ? 'business’s' : 'legal'} name is used. It can’t be changed after approval.`}
        />
        <CategoryChecks
          legend={`${words.choose} *`}
          legendWeight="font-semibold"
          choices={K.choices}
          checked={categoriesFromField(initial.categories)}
          error={errors.categories}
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
            defaultValue={value('description')}
            placeholder={words.about}
            className={textareaClass}
          />
          {errors.description ? (
            <p className="text-destructive text-sm">{errors.description}</p>
          ) : null}
        </div>
        {added ? (
          <>
            {props.kind === 'service' ? (
              <>
                <Field
                  label={<>Street address{OPTIONAL}</>}
                  name="addressLine1"
                  autoComplete="address-line1"
                  defaultValue={value('addressLine1')}
                  error={errors.addressLine1}
                  hint="Shown on your listing. Left blank, only your city and state show."
                />
                <Field
                  label={<>Suite or unit{OPTIONAL}</>}
                  name="addressLine2"
                  autoComplete="address-line2"
                  defaultValue={value('addressLine2')}
                  error={errors.addressLine2}
                />
              </>
            ) : null}
            <Field
              label="ZIP code *"
              name="postalCode"
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="5 digits"
              defaultValue={value('postalCode')}
              required
              error={errors.postalCode}
              hint={words.zip}
            />
            <Field
              label={
                K.ownPhone.required ? (
                  `${K.ownPhone.label} *`
                ) : (
                  <>
                    {K.ownPhone.label}
                    {OPTIONAL}
                  </>
                )
              }
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="(801) 555-0100"
              defaultValue={value('phone')}
              required={K.ownPhone.required}
              error={errors.phone}
              hint={K.ownPhone.hint}
            />
          </>
        ) : (
          <>
            {K.shows.beforePhone ? shows : null}
            <Field
              label={`${words.phone} *`}
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="(801) 555-0100"
              defaultValue={value('phone')}
              required
              error={errors.phone}
              hint={words.phoneHint}
            />
            {K.shows.beforePhone ? null : shows}
            <Field
              label={K.websiteRequired ? 'Website *' : <>Website{OPTIONAL}</>}
              name="website"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder={words.website}
              defaultValue={value('website')}
              required={K.websiteRequired}
              error={errors.website}
              hint={words.websiteHint}
            />
          </>
        )}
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
        {added ? null : (
          <Field
            label="Business email *"
            name="email"
            type="email"
            autoComplete="email"
            placeholder={words.email}
            defaultValue={value('email')}
            required
            error={errors.email}
            hint={
              mode === 'account'
                ? 'You’ll log in with this address, and CARZA will write to you here. Members don’t see it.'
                : 'CARZA will write to the business here. Members don’t see it.'
            }
          />
        )}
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

      <AccessPanel title={`${mode === 'account' ? '05' : '04'} / Review`} hint={words.review}>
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
