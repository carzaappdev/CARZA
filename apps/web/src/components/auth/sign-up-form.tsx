'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MailCheckIcon } from 'lucide-react';
import {
  alreadyHasAccount,
  authErrorMessage,
  fieldErrors,
  showsOnEmailForm,
  signUpSchema,
} from '@carza/shared';
import { AgreedTexts } from '@/components/legal/agreed-texts';
import { LEGAL_VERSION } from '@/components/legal/legal';
import { createClient } from '@/lib/supabase/browser';
import { takeEmail } from '@/lib/email-handoff';
import { useBotCheck } from './bot-check';
import {
  Field,
  FormMessage,
  PasswordField,
  SubmitButton,
  UsernameField,
  useFocusFirstInvalid,
} from './fields';

const link = 'text-foreground font-semibold underline underline-offset-4';

/** Under the email field when that email already has an account: the two ways back in. */
function HasAccount({ next }: { next: string }) {
  return (
    <>
      This email already has a Carza account.{' '}
      <Link href={{ pathname: '/sign-in', query: { next } }} className={link}>
        Sign in
      </Link>
      , or{' '}
      <Link href="/reset-password" className={link}>
        reset your password
      </Link>{' '}
      if you’ve forgotten it.
    </>
  );
}

/**
 * `next`: where signing in goes afterwards (a same-origin path, checked by the page). `children` (the
 * heading) is hidden once the email is sent.
 */
export function SignUpForm({ next, children }: { next: string; children: ReactNode }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, ReactNode>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // The address this form last saw a link go to (see the email throttle below).
  const lastSent = useRef<string | null>(null);
  const bot = useBotCheck();

  // Came from the welcome screen's Join Carza with an email typed there: it's filled in here.
  useEffect(() => {
    const email = takeEmail('/sign-up');
    const field = formRef.current?.elements.namedItem('email');
    if (email && field instanceof HTMLInputElement) field.value = email;
  }, [formRef]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = signUpSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    setPending(true);

    const { email, password, displayName, username } = parsed.data;
    const supabase = createClient();
    // Asked before the account is made: a username someone already has (or one Carza keeps for itself)
    // is said on the field, while there is still a form to change it on. Only a clear "no" stops the
    // form. If the question can't be asked, joining goes ahead: the database has the last word, and
    // setup offers the choice again to anyone who didn't get the name they asked for.
    const free = await supabase.rpc('username_available', { p_username: username });
    if (free.data === false) {
      setPending(false);
      return setErrors({ username: 'That username is taken.' });
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      // Carza's email template links to /auth/confirm. emailRedirectTo is the fallback for Supabase's
      // default template (PKCE code → /auth/callback), so confirming works either way.
      options: {
        ...(await bot.proof()),
        data: { display_name: displayName, username, agreed_to: LEGAL_VERSION },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/welcome&from=signup`,
      },
    });
    // With email confirmation switched off in Supabase, the account is signed in right away.
    if (data.session) return router.push('/welcome');
    setPending(false);
    // An email that already has an account is told so, on the field (Mahdy, 2026-12-12). It used to get
    // "Check your email" like a new one, which read as a second account being made: none was, and no
    // email went out.
    if (alreadyHasAccount(data.user, error?.code))
      return setErrors({ email: <HasAccount next={next} /> });
    // The email throttle has two causes and one code. Asking again within a minute of a link going to
    // this address: the link is on its way, so it is the inbox again. Or the project's hourly limit
    // on emails, where nothing is sent and no account is made: that one is an error like any other.
    const onItsWay = error?.code === 'over_email_send_rate_limit' && email === lastSent.current;
    if (error && !onItsWay) return setFormError(authErrorMessage(error.code));
    lastSent.current = email;
    setSentTo(email);
  }

  if (sentTo) return <CheckInbox email={sentTo} onStartOver={() => setSentTo(null)} />;

  return (
    <>
      {children}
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
          label="Display name"
          name="displayName"
          autoComplete="name"
          placeholder="Your name"
          required
          error={errors.displayName}
        />
        <UsernameField error={errors.username} />
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          error={errors.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          placeholder="Create a password"
          required
          error={errors.password}
          hint="At least 10 characters, with letters and numbers."
        />
        <AgreeCheckbox error={errors.agree} />
        {bot.place}
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </form>
    </>
  );
}

/** Required: the person confirms they're 18+ and accepts the Terms. Unchecked, the form won't submit. */
function AgreeCheckbox({ error }: { error?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          type="checkbox"
          name="agree"
          id="agree"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'agree-error' : undefined}
          className="accent-foreground mt-0.5 size-5 shrink-0"
        />
        <span>
          I’m 18 or older and I agree to <AgreedTexts className={link} />
        </span>
      </label>
      {error ? (
        <p id="agree-error" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const RESEND_COOLDOWN = 60;

/** After sign-up: where the email went, how to get another, and a way back if the address was wrong. */
function CheckInbox({ email, onStartOver }: { email: string; onStartOver: () => void }) {
  const [wait, setWait] = useState(RESEND_COOLDOWN);
  const [note, setNote] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const bot = useBotCheck();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function resend() {
    setWait(RESEND_COOLDOWN);
    const { error } = await createClient().auth.resend({
      type: 'signup',
      email,
      options: {
        ...(await bot.proof()),
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/welcome&from=signup`,
      },
    });
    if (error?.code === 'captcha_failed') setWait(0); // nothing was sent: they can ask again at once
    setNote(
      showsOnEmailForm(error?.code)
        ? { tone: 'error', text: authErrorMessage(error?.code) }
        : { tone: 'success', text: 'Sent. It can take a minute to arrive.' },
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 text-center" role="status">
      <span className="bg-success/10 text-success grid size-14 place-items-center rounded-full">
        <MailCheckIcon className="size-7" aria-hidden />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-xl font-bold tracking-tight">Check your email</h2>
        <p className="text-muted-foreground text-[15px]">
          We sent a link to <span className="text-foreground font-medium break-all">{email}</span>.
          Open it to finish setting up your account.
        </p>
      </div>
      {note ? <FormMessage tone={note.tone}>{note.text}</FormMessage> : null}
      {bot.place}
      <p className="text-muted-foreground text-sm">
        Nothing yet? Check spam, or{' '}
        <button
          type="button"
          onClick={resend}
          disabled={wait > 0}
          className="text-foreground font-semibold underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground disabled:text-muted-foreground disabled:no-underline"
        >
          {wait > 0 ? `resend in ${wait}s` : 'send it again'}
        </button>
        .
      </p>
      <button
        type="button"
        onClick={onStartOver}
        className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
      >
        Wrong email? Start over
      </button>
    </div>
  );
}
