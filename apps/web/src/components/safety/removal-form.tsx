'use client';

import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import {
  CONTACT_EMAIL,
  REMOVAL_HOURS,
  fieldErrors,
  removalReference,
  removalRequestSchema,
} from '@carza/shared';
import { Field, FormMessage, SubmitButton, useFocusFirstInvalid } from '@/components/auth/fields';
import { OPTIONAL, textareaClass } from '@/components/dealer/ui';
import { requestImageRemoval } from '@/lib/actions/safety';

/**
 * Asks Carza to take down an intimate image. Works without an account; the server checks it all again.
 * `where` is the link of what someone was about to report.
 */
export function RemovalForm({ where }: { where: string }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; email: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = removalRequestSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      // A lost connection must not cost anyone what they wrote here.
      const result = await requestImageRemoval(values).catch(() => null);
      if (result?.ok) return setSent({ id: result.data.id, email: parsed.data.email });
      setFormError(
        result?.error.message ?? 'Couldn’t send it. Check your connection and try again.',
      );
    });
  }

  if (sent) {
    return (
      <div
        role="status"
        tabIndex={-1}
        ref={(panel) => panel?.focus()}
        className="flex scroll-mt-24 flex-col gap-2 rounded-2xl border p-5 outline-none"
      >
        <h3 className="text-foreground text-lg font-semibold">We have your request</h3>
        <p>
          Your reference is <strong className="text-foreground">{removalReference(sent.id)}</strong>
          . We’ll act on it within {REMOVAL_HOURS} hours and write to{' '}
          <span className="break-words">{sent.email}</span>.
        </p>
        <p>To add something, write to {CONTACT_EMAIL} with your reference.</p>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={onSubmit}
      noValidate
      className="text-foreground flex flex-col gap-5"
    >
      <fieldset
        aria-describedby={errors.who ? 'who-error' : undefined}
        className="flex flex-col gap-2"
      >
        <legend className="mb-2 text-sm font-semibold">Who is shown?</legend>
        {[
          ['me', 'Me'],
          ['someone-else', 'Someone I’m acting for, with their OK or as their parent or guardian'],
        ].map(([value, label]) => (
          <Tick key={value} type="radio" name="who" value={value} invalid={Boolean(errors.who)}>
            {label}
          </Tick>
        ))}
        <ErrorText name="who" error={errors.who} />
        <Tick type="checkbox" name="minor">
          The person shown was under 18
        </Tick>
      </fieldset>
      <TextBox
        name="location"
        label="Where is it on Carza?"
        placeholder="Paste a link, or say whose post, reel or profile it’s on"
        defaultValue={where}
        error={errors.location}
      />
      <TextBox
        name="details"
        label={<>Anything that helps us{OPTIONAL}</>}
        placeholder="What it shows, who shared it, how you found it"
        error={errors.details}
      />
      <Field
        label="Your email address"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        required
        error={errors.email}
        hint="We write to you here about your request."
      />
      <Field
        label="Your full name"
        name="name"
        autoComplete="name"
        placeholder="Your name"
        maxLength={120}
        required
        error={errors.name}
        hint="Typing your name here signs your request."
      />
      <div className="flex flex-col gap-1.5">
        <Tick type="checkbox" name="noConsent" invalid={Boolean(errors.noConsent)}>
          I believe in good faith that this was shared without the consent of the person shown, and
          what I say here is true.
        </Tick>
        <ErrorText name="noConsent" error={errors.noConsent} />
      </div>
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <SubmitButton pending={pending}>Send request</SubmitButton>
    </form>
  );
}

function ErrorText({ name, error }: { name: string; error?: string }) {
  return error ? (
    <p id={`${name}-error`} className="text-destructive text-sm">
      {error}
    </p>
  ) : null;
}

function Tick({
  type,
  name,
  value,
  invalid,
  children,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  value?: string;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 text-sm leading-relaxed">
      <input
        type={type}
        name={name}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${name}-error` : undefined}
        className="accent-foreground mt-0.5 size-5 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

function TextBox({
  name,
  label,
  placeholder,
  defaultValue,
  error,
}: {
  name: string;
  label: ReactNode;
  placeholder: string;
  defaultValue?: string;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={name} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        rows={3}
        maxLength={2000}
        placeholder={placeholder}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        className={textareaClass}
      />
      <ErrorText name={name} error={error} />
    </div>
  );
}
