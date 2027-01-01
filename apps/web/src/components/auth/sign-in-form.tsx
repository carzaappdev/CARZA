'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ComponentProps, type FormEvent } from 'react';
import { authErrorMessage, fieldErrors, signInSchema } from '@carza/shared';
import { takeEmail } from '@/lib/email-handoff';
import { rememberChoice } from '@/lib/keep-signed-in';
import { createClient } from '@/lib/supabase/browser';
import { useBotCheck } from './bot-check';
import { Field, FormMessage, PasswordField, SubmitButton, useFocusFirstInvalid } from './fields';
import { OAuthButtons } from './oauth-buttons';

const MEMBER_COPY = {
  email: 'Email address',
  emailPlaceholder: 'you@example.com',
  submit: 'Sign In',
};

/**
 * Email and password sign-in. Dealer Login uses the same form (and the same check) with its own
 * wording. `prefill`: a business login, which takes the work email typed on the first welcome screen's
 * Business login, if one is waiting, and leaves only the password to type. `providers`: the members'
 * page, which also offers Google and Apple under the form. "Keep me signed in" (ticked to start with)
 * covers every way in on the page; the welcome screen holds the box's state itself (`keep`), so it
 * survives a visit to Join or Business login, and gives back the address typed before
 * (`defaultEmail`).
 */
export function SignInForm({
  next,
  initialMessage,
  copy = MEMBER_COPY,
  prefill = false,
  providers,
  defaultEmail,
  keep: heldKeep,
  onKeepChange,
}: {
  next: string;
  initialMessage: { tone: 'error' | 'success'; text: string } | null;
  copy?: typeof MEMBER_COPY;
  prefill?: boolean;
  providers?: ComponentProps<typeof OAuthButtons>['providers'];
  defaultEmail?: string;
  keep?: boolean;
  onKeepChange?: (keep: boolean) => void;
}) {
  const router = useRouter();
  const [ownKeep, setOwnKeep] = useState(true);
  const keep = heldKeep ?? ownKeep;
  const setKeep = onKeepChange ?? setOwnKeep;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(
    initialMessage?.tone === 'error' ? initialMessage.text : null,
  );
  const [notice, setNotice] = useState(
    initialMessage?.tone === 'success' ? initialMessage.text : null,
  );
  const [pending, setPending] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const bot = useBotCheck();

  useEffect(() => {
    const email = prefill ? takeEmail(window.location.pathname) : null;
    const fields = formRef.current?.elements;
    if (!email || !fields) return;
    const typed = fields.namedItem('email');
    const password = fields.namedItem('password');
    if (typed instanceof HTMLInputElement) typed.value = email;
    if (password instanceof HTMLInputElement) password.focus();
  }, [prefill, formRef]);

  async function resendConfirmation() {
    if (!unconfirmedEmail) return;
    const { error } = await createClient().auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: {
        ...(await bot.proof()),
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/welcome&from=signup`,
      },
    });
    if (error) return setFormError(authErrorMessage(error.code));
    setResent(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = signInSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    setNotice(null);
    setPending(true);

    const options = await bot.proof();
    rememberChoice(keep);
    const { error } = await createClient().auth.signInWithPassword({ ...parsed.data, options });
    if (error) {
      rememberChoice(true); // a failed attempt leaves no choice behind
      setFormError(authErrorMessage(error.code));
      setUnconfirmedEmail(error.code === 'email_not_confirmed' ? parsed.data.email : null);
      setResent(false);
      setPending(false);
      return;
    }
    // `next` was validated by safeNextPath on the server (same-origin path); typed routes can't know that.
    router.replace(next as Route);
    router.refresh();
  }

  return (
    <>
      <form
        ref={formRef}
        method="post"
        onFocus={bot.start}
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-4"
      >
        {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
        {notice && !formError ? <FormMessage tone="success">{notice}</FormMessage> : null}
        {unconfirmedEmail ? (
          resent ? (
            <FormMessage tone="success">We&apos;ve sent a new confirmation link.</FormMessage>
          ) : (
            <button
              type="button"
              onClick={resendConfirmation}
              className="text-foreground font-semibold underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground self-start text-sm"
            >
              Resend confirmation email
            </button>
          )
        ) : null}
        <Field
          label={copy.email}
          name="email"
          type="email"
          autoComplete="email"
          placeholder={copy.emailPlaceholder}
          defaultValue={defaultEmail}
          required
          error={errors.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          required
          error={errors.password}
        />
        <div className="flex flex-wrap items-center gap-x-3">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              name="keep"
              checked={keep}
              onChange={(event) => setKeep(event.target.checked)}
              className="accent-foreground size-5 shrink-0"
            />
            Keep me signed in
          </label>
          <Link
            href="/reset-password"
            className="ml-auto px-2 text-sm font-semibold underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        {bot.place}
        <SubmitButton pending={pending}>{copy.submit}</SubmitButton>
      </form>
      {providers ? <OAuthButtons next={next} providers={providers} keep={keep} /> : null}
    </>
  );
}
