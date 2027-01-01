'use client';

import { useState, type FormEvent } from 'react';
import {
  authErrorMessage,
  fieldErrors,
  resetPasswordSchema,
  showsOnEmailForm,
} from '@carza/shared';
import { createClient } from '@/lib/supabase/browser';
import { useBotCheck } from './bot-check';
import { Field, FormMessage, SubmitButton, useFocusFirstInvalid } from './fields';

export function ResetPasswordForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const bot = useBotCheck();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = resetPasswordSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    setPending(true);
    // Carza's template links to /auth/confirm → /update-password; redirectTo covers the default template.
    const { error } = await createClient().auth.resetPasswordForEmail(parsed.data.email, {
      ...(await bot.proof()),
      redirectTo: `${window.location.origin}/auth/callback?next=/update-password&from=recovery`,
    });
    setPending(false);
    if (showsOnEmailForm(error?.code)) return setFormError(authErrorMessage(error?.code));
    setSent(true);
  }

  if (sent) {
    return (
      <FormMessage tone="success">
        If an account exists for that email, we&apos;ve sent a link to reset your password. It
        expires in an hour, so open it soon (check spam if it isn&apos;t there in a minute).
      </FormMessage>
    );
  }

  return (
    <form
      ref={formRef}
      method="post"
      onFocus={bot.start}
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
    >
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        error={errors.email}
      />
      {bot.place}
      <SubmitButton pending={pending}>Send reset link</SubmitButton>
    </form>
  );
}
